"""Rebuild frozen SciFact rankings from saved judgments, then open the evaluation key."""
import argparse
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent / "scifact300"
PINS = {"judgments": "49017783d8af9b8020b1aacd2e1b476ce5c3199f494b31d1ac438bd4138d0f17",
        "evaluation": "d6a6a649d7aa7f1d48eb76075d576792ef69af99b2e78cbe7d151b13b671df65",
        "recipe": "f3ee4117f546d669888c50a1256189e6d8f3133bf053fe6476851ffb67891f10"}
STAGES = ("full_text", "source_grade", "pairwise")


def load(name):
    raw = (HERE / (name + ".json")).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PINS[name]:
        raise ValueError("Frozen input changed: " + name)
    return json.loads(raw)


def rank(row):
    pool, scores, grades, pairs = (row[k] for k in ("pool", "scores", "source", "pairs"))
    if len(pool) != 100 or len(set(pool)) != 100 or len(scores) != 100:
        raise ValueError("Incomplete or duplicate candidate pool")
    baseline = sorted(pool, key=dict(zip(pool, scores)).__getitem__, reverse=True)
    if set(grades) != set(baseline[:20]):
        raise ValueError("Source grades outside the bounded pool")
    source = sorted(baseline[:20], key=grades.__getitem__, reverse=True) + baseline[20:]
    shortlist = source[:10]
    points = dict.fromkeys(shortlist, 0)
    votes = {}
    for a, b, forward, reverse in pairs:
        k = tuple(sorted((a, b)))
        if k in votes or a == b or not {a, b} <= points.keys():
            raise ValueError("Unexpected pair")
        if {forward, reverse} - {"A", "B", "equal", "neither", "abstain"}:
            raise ValueError("Invalid choice")
        if (forward, reverse) in (("A", "B"), ("B", "A")):
            winner = a if forward == "A" else b
            votes[k] = ("decisive", winner)
            points[winner] += 2
        else:
            reason = "abstain" if "abstain" in (forward, reverse) else (forward if forward == reverse and forward in ("equal", "neither") else "inconsistent")
            votes[k] = (reason, None)
            points[a] += 1
            points[b] += 1
    if len(votes) != 45:
        raise ValueError("Missing tournament pair")
    fallback = any(reason == "abstain" for reason, _ in votes.values())
    final = (shortlist if fallback else sorted(shortlist, key=points.__getitem__, reverse=True)) + source[10:]
    return (baseline, source, final), votes, fallback


def digest(order):
    return hashlib.sha256(json.dumps(order, separators=(",", ":")).encode()).hexdigest()


def metrics(order, gold):
    ranked = [i for i, doc in enumerate(order, 1) if doc in gold]
    dcg = lambda ranks: sum(1 / math.log2(i + 1) for i in ranks if i <= 10)
    return (min(ranked, default=101), dcg(ranked) / dcg(range(1, min(len(gold), 10) + 1)))


def run():
    recipe = load("recipe")
    ranked = {q: rank(row) for q, row in load("judgments").items()}
    key = load("evaluation")
    if set(key) != set(ranked) or len(key) != recipe["dataset"]["queries"]:
        raise ValueError("Evaluation coverage mismatch")
    stages = [[] for _ in range(3)]
    diagnosis, misses, trace = [], [], {}
    fallbacks = 0
    for q, (orders, votes, fallback) in ranked.items():
        ev = key[q]
        if [digest(order) for order in orders] != ev["stages"] or [False, fallback] != ev["fallback"]:
            raise ValueError("Archived order or fallback mismatch: " + q)
        gold = set(ev["gold"])
        final = orders[-1]
        trace[q] = {"orders": dict(zip(STAGES, orders)),
                    "source_fallback": False, "pairwise_fallback": fallback,
                    "pair_outcomes": dict(Counter(reason for reason, _ in votes.values()))}
        ms = [metrics(order, gold) for order in orders]
        for stage, m in zip(stages, ms):
            stage.append(m)
        r = ms[-1][0]
        fallbacks += fallback
        if 2 <= r <= 10:
            best = final[r - 1]
            reason, winner = votes[tuple(sorted((best, final[0])))]
            outcome = ("gold_preferred" if winner == best else "winner_preferred") if reason == "decisive" else reason
            diagnosis.append({"query": q, "best_gold": best, "first": final[0], "rank": r,
                              "direct_vote": outcome, "whole_query_fallback": fallback,
                              "gold_in_top10": len(gold.intersection(final[:10]))})
        elif r > 10:
            misses.append({"query": q, "baseline_rank": ms[0][0], "source_rank": ms[1][0],
                           "bucket": "absent_from_100" if r == 101 else ("ranks_11_20" if r <= 20 else "ranks_21_100")})
    totals = dict(zip(STAGES, [{"ndcg10": 100 * math.fsum(s for _, s in stage) / len(stage),
                               "hit1_5_10": [sum(r <= k for r, _ in stage) for k in (1, 5, 10)]}
                              for stage in stages]))
    expected = recipe["expected"]
    if fallbacks != expected["fallback_query_count"] or len(diagnosis) != 71 or len(misses) != 13:
        raise ValueError("Unexpected benchmark population")
    for stage, target in expected["all_300_replay"].items():
        got = totals[stage]
        if (got["hit1_5_10"] != target["hit1_5_10"] or
                not math.isclose(got["ndcg10"], target["ndcg10"], rel_tol=0, abs_tol=1e-10)):
            raise ValueError("Unexpected replay metrics: " + stage)
    def counts(rows, field):
        return dict(Counter(row[field] for row in rows))
    summary = {"queries": len(key), "exact_stage_rankings": len(trace) * len(STAGES), "exact_pair_fallbacks": fallbacks,
               "stages": totals,
               "71_direct_votes": counts(diagnosis, "direct_vote"),
               "71_used_tournament": counts([r for r in diagnosis if not r["whole_query_fallback"]], "direct_vote"),
               "71_fell_back": counts([r for r in diagnosis if r["whole_query_fallback"]], "direct_vote"),
               "13_outside_top10": counts(misses, "bucket"),
               "provider_calls": 0, "metered_cost_usd": 0,
               "future_live_max_requests_per_second": recipe["live_reproduction"]["future_max_requests_per_second"]}
    return summary, {"top10_misses_at_first": diagnosis, "outside_top10": misses}, trace


def write_review(out):
    summary, diagnostics, trace = run()
    out.mkdir(exist_ok=False)
    products = {"summary": summary, "diagnosis": diagnostics, "stages": trace,
                "rankings": {q: row["orders"]["pairwise"] for q, row in trace.items()}}
    review = {"schema_version": 1, "mode": "cached_judgment_replay",
              "live_reproduction": "NOT_RUN", "submission_result": False,
              "recipe_sha256": PINS["recipe"], "recipe": load("recipe"),
              "ndcg_scale": "0-100", "summary": summary,
              "artifacts": {name: name + ".json" for name in products}}
    # Write the index last so a failed run cannot appear complete.
    for name, obj in {**products, "review": review}.items():
        (out / (name + ".json")).write_text(json.dumps(obj, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="Create a new directory for reports and public document rankings.")
    args = parser.parse_args()
    summary = write_review(args.out) if args.out else run()[0]
    print(json.dumps(summary, indent=2))
