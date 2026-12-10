"""MTEB SearchProtocol for the frozen Evidence Desk SciFact recipe."""

import argparse
import csv
import hashlib
import io
import json
import math
import os
import subprocess
from pathlib import Path

from scifact_mteb import evaluate
from scifact_progress import report_progress
from scifact_replay import STAGES, load, metrics

HERE = Path(__file__).resolve().parent
EXPECTED_RANKINGS = "0e87dc3c7aba6bbfdb6d1a26b743403c89bbb855d47c9fe9861570ee221e12d8"
EXPECTED_POOLS = "4da669e6b718ee4fb4c3c3ef59b98b6c923dcb3daa75c3c85d55b4f851d56ce9"


def scifact_revision(mode):
    return "jev113-recipe-v1" if mode == "receipts" else "jev113-uniform-v2"


class EvidenceDeskSearch:
    """Build rankings from MTEB rows. Receipt mode never imports the live transport."""

    def __init__(self, work, bge, python, *, receipts=None, live_key_file=None, mock_jev=False, node="node"):
        if sum((receipts is not None, live_key_file is not None, mock_jev)) != 1:
            raise ValueError("Select exactly one explicit transport")
        self.work = Path(work).resolve()
        self.work.mkdir(mode=0o700)
        self.model = Path(bge).resolve()
        self.python = str(Path(python).absolute())
        self.node = str(node)
        self.mode = "mock" if mock_jev else "receipts" if receipts is not None else "live"
        self.transport = [] if mock_jev else [str(Path(receipts or live_key_file).absolute())]
        self.cache = self.work / "index"
        self.cache.mkdir(mode=0o700)
        self.corpus = None
        self.searches = 0
        self.last_run = None
        self._mteb_model_meta = None

    @property
    def mteb_model_meta(self):
        if self._mteb_model_meta is not None:
            return self._mteb_model_meta
        from mteb.models import ModelMeta

        suffix = "offline-receipts" if self.mode == "receipts" else self.mode
        return ModelMeta.create_empty().model_copy(update={
            "name": f"EvidenceDesk/scifact-search-{suffix}",
            "revision": scifact_revision(self.mode),
        })

    @mteb_model_meta.setter
    def mteb_model_meta(self, meta):
        self._mteb_model_meta = meta

    def index(self, corpus, **_):
        if self.corpus is not None:
            raise ValueError("Use a new search instance to index another corpus")
        # The Node worker builds the lexical index and the cached BGE index lazily.
        rows = [{"_id": row["id"], "title": row["title"], "text": row["text"]} for row in corpus]
        self.ids = {row["_id"] for row in rows}
        if len(rows) != 5183 or len(self.ids) != len(rows):
            raise ValueError("Expected the 5,183 unique SciFact documents")
        self.corpus = self.work / "corpus.json"
        with self.corpus.open("x") as file:
            json.dump(rows, file, ensure_ascii=False)

    def search(self, queries, *, top_k, top_ranked=None, **_):
        if self.corpus is None or top_ranked is not None:
            raise ValueError("Index the corpus first; full retrieval does not accept candidate pools")
        if not isinstance(top_k, int) or top_k < 1:
            raise ValueError("top_k must be a positive integer")
        if self.mode == "live" and self.searches:
            raise ValueError("Only one benchmark search is allowed per explicit live run")
        rows = [{"_id": row["id"], "text": row["text"]} for row in queries]
        if not 1 <= len(rows) <= 300 or len({row["_id"] for row in rows}) != len(rows):
            raise ValueError("Expected one SciFact batch of up to 300 unique queries")
        self.searches += 1
        run = self.work / f"search-{self.searches}"
        run.mkdir(mode=0o700)
        with (run / "queries.json").open("x") as file:
            json.dump(rows, file, ensure_ascii=False)

        env = {"PATH": os.environ.get("PATH", os.defpath), "HOME": str(self.work), "TMPDIR": str(self.work)}
        progress = os.environ.get("EVIDENCE_DESK_PROGRESS_FILE")
        if self.searches == 1 and len(rows) == 300 and progress:
            env["EVIDENCE_DESK_PROGRESS_FILE"] = progress
        if self.mode != "receipts":
            for name in ("EVIDENCE_DESK_CANCEL_FILE", "EVIDENCE_DESK_LIVE_KEY_ID"):
                if name in os.environ:
                    env[name] = os.environ[name]
        result = subprocess.run([
            self.node, str(HERE / "scifact_search.mjs"), str(self.corpus), str(run / "queries.json"),
            str(self.model), self.python, str(self.cache), str(run), self.mode, *self.transport,
        ], env=env, capture_output=True, text=True, timeout=1800)
        if result.returncode:
            if self.mode == "receipts" and "Exact request miss at sequence" in result.stderr:
                raise ValueError("No exact saved JEV receipt for computed requests")
            diagnostic = result.stderr if self.mode == "receipts" else result.stdout
            raise RuntimeError("Evidence Desk search did not complete: " + diagnostic[-2400:])
        if result.stdout:
            print(result.stdout, end="", flush=True)
        ranked = run / "ranked"
        execution = json.loads((ranked / "execution.json").read_bytes())
        raw = (ranked / "rankings-locked.json").read_bytes()
        if execution["status"] != "COMPLETE" or hashlib.sha256(raw).hexdigest() != execution["ranking_sha256"]:
            raise ValueError("Incomplete ranking or invalid lock")
        ranks = json.loads(raw)
        if ranks.keys() != {row["_id"] for row in rows}:
            raise ValueError("Ranking query IDs do not match search inputs")
        output = {}
        for query_id, packet in ranks.items():
            order = packet["orders"][-1]
            if len(order) != 100 or len(set(order)) != 100 or not set(order) <= self.ids:
                raise ValueError("Expected 100 unique ranked documents from the indexed corpus")
            # The tournament's ordering is authoritative; MTEB needs monotone scores.
            output[query_id] = {doc: float(len(order) - rank)
                                for rank, doc in enumerate(order[:top_k])}
        self.last_run = run
        return output


def verify_offline(model, score, hits):
    run = model.last_run
    if model.searches != 1 or run is None:
        raise ValueError("Expected a single corpus-driven SciFact search")
    lock = json.loads((run / "ranked/replay-lock.json").read_bytes())
    if (lock["queries"], lock["total_matched"], lock["missing"], lock["unused"],
            lock["live_calls_this_replay"], lock["ranking_sha256"], lock["regenerated_test_pools_sha256"],
            score["ndcg_at_10"], hits) != (
            300, 5940, 0, 0, 0, EXPECTED_RANKINGS, EXPECTED_POOLS, 0.83424, [219, 271, 286]):
        raise ValueError("Offline SearchProtocol replay differs from the frozen run")
    return lock


def score_stages(data, run):
    # Score intermediate orders only after the search has verified their lock.
    raw = (data / "qrels/test.tsv").read_bytes()
    if hashlib.sha256(raw).hexdigest() != load("recipe")["dataset"]["file_sha256"]["qrels/test.tsv"]:
        raise ValueError("Unexpected qrels revision for stage metrics")
    gold = {}
    for query, doc, grade in list(csv.reader(io.StringIO(raw.decode()), delimiter="\t"))[1:]:
        if int(grade) > 0:
            gold.setdefault(query, set()).add(doc)
    pools = json.loads((run / "retrieval/pools.json").read_bytes())
    ranks = json.loads((run / "ranked/rankings-locked.json").read_bytes())
    orders = {name: [] for name in ("retrieval", *STAGES)}
    for query, docs in gold.items():
        for name, order in zip(orders, [pools[query], *ranks[query]["orders"]]):
            orders[name].append(metrics(order, docs))
    return {name: {"ndcg10": round(math.fsum(s for _, s in rows) / len(rows), 5),
                   "hits": [sum(r <= k for r, _ in rows) for k in (1, 5, 10)]}
            for name, rows in orders.items()}


def verify_query_text(model):
    ranked_run = model.last_run
    original = json.loads((ranked_run / "retrieval/pools.json").read_bytes())
    first_id = min(original, key=int)
    text = "What evidence distinguishes cold exposure from voluntary exercise?"
    for done, query_id in enumerate((first_id, "novel-synthetic-query"), 1):
        try:
            model.search([{"id": query_id, "text": text}], top_k=100)
        except ValueError as exc:
            if str(exc) != "No exact saved JEV receipt for computed requests":
                raise
        else:
            raise ValueError("Changed query unexpectedly received saved judgments")
        probe = model.work / f"search-{model.searches}"
        retrieved = json.loads((probe / "retrieval/pools.json").read_bytes())
        if list(retrieved) != [query_id] or len(retrieved[query_id]) != 100 or (probe / "ranked").exists():
            raise ValueError("Expected independent retrieval and no ranking on the receipt miss")
        if retrieved[query_id] == original[first_id]:
            raise ValueError("Changed query text returned the archived candidate order")
        report_progress("controls", done)


def write_fresh_summary(data, model, score, hits):
    ranked = model.last_run / "ranked"
    execution = json.loads((ranked / "execution.json").read_bytes())
    live = model.mode == "live"
    if (model.searches != 1 or execution["mode"] != ("live" if live else "fake")
            or execution["status"] != "COMPLETE" or execution["unknown_usage"] != 0):
        raise ValueError("Invalid fresh ranking receipt")
    stage_scores = score_stages(data, model.last_run)
    final = {"ndcg10": score["ndcg_at_10"], "hits": hits}
    if stage_scores["pairwise"] != final:
        raise ValueError("Stage report differs from the final MTEB score")
    with (model.work / "fresh-summary.json").open("x") as file:
        json.dump({"mode": "fresh_live_benchmark" if live else "mock_jev_benchmark",
                   "queries": 300, "corpus_documents": 5183, "model": execution["model"],
                   "ranking_sha256": execution["ranking_sha256"], "score": final, "stage_scores": stage_scores,
                   "provider_calls": execution["requests"] if live else 0,
                   "mock_calls": 0 if live else execution["requests"], "submission_result": False},
                  file, indent=2)
    report_progress("score", 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="Pinned local SciFact directory")
    parser.add_argument("bge", type=Path, help="Pinned local BGE model directory")
    parser.add_argument("python", type=Path, help="Interpreter with the pinned BGE dependencies")
    parser.add_argument("work", type=Path, help="New local directory for outputs")
    parser.add_argument("--node", default="node")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--receipts", type=Path)
    mode.add_argument("--live-key-file", type=Path, help="Explicit live mode; can incur charges")
    mode.add_argument("--mock-jev", action="store_true", help="Local test only; rebuild and score all queries with no provider calls")
    args = parser.parse_args()
    model = EvidenceDeskSearch(args.work, args.bge, args.python, node=args.node,
                               receipts=args.receipts, live_key_file=args.live_key_file, mock_jev=args.mock_jev)
    score, hits = evaluate(args.data, model.work / "mteb-result.json", search_model=model)
    if model.mode == "receipts":
        lock = verify_offline(model, score, hits)
        stage_scores = score_stages(args.data, model.last_run)
        if stage_scores["pairwise"] != {"ndcg10": score["ndcg_at_10"], "hits": hits}:
            raise ValueError("Stage report differs from the final MTEB score")
        report_progress("score", 1)
        verify_query_text(model)
        with (model.work / "verification.json").open("x") as file:
            json.dump({**lock, "ndcg_at_10": score["ndcg_at_10"], "hit1_5_10": hits, "stage_scores": stage_scores,
                       "changed_query_rejected": True, "novel_query_rejected": True,
                       "candidates_per_query": 100, "submission_result": False}, file, indent=2)
        print("PASS: 300 queries, 5,940 request matches, nDCG@10 0.83424; both query-text probes passed")
    else:
        write_fresh_summary(args.data, model, score, hits)
