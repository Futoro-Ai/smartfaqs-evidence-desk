"""Load Evidence Desk's pinned SciFact SearchProtocol in a local MTEB process."""

import argparse
from functools import partial
import hashlib
import json
import os
import sys
from pathlib import Path
from tempfile import mkdtemp

from scifact_mteb import deny_network, evaluate
from scifact_search_protocol import EvidenceDeskSearch, scifact_revision, verify_offline, verify_query_text, write_fresh_summary

NAMES = {
    "receipts": "EvidenceDesk/scifact-search-offline-receipts",
    "mock": "EvidenceDesk/scifact-search-mock",
    "live": "EvidenceDesk/scifact-search-live",
}


def reviewer_paths(config, mode):
    with config.open() as file:
        data = json.load(file)
    fields = ["dataset", "model", "bgePython", "output"]
    if mode == "receipts":
        fields.append("receipts")
    elif mode == "live":
        fields.append("liveKeyFile")
    paths = {}
    for field in fields:
        value = data.get(field) if isinstance(data, dict) else None
        if not isinstance(value, str) or not Path(value).is_absolute():
            raise ValueError(f"reviewer.json requires an absolute {field} path")
        paths[field] = Path(value)
    return paths


def load_scifact(name, *, revision, config, approved_cap_usd=None):
    mode = next((mode for mode, model_name in NAMES.items() if model_name == name), None)
    if mode is None or revision != scifact_revision(mode):
        raise ValueError("Only the pinned Evidence Desk SciFact implementations are supported")
    if mode == "live":
        if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
            raise ValueError("Live runs are local only")
        limits = json.loads(Path(__file__).with_name("scifact-live-limits.json").read_bytes())
        cap = limits["meteredBudgetUsd"]
        if approved_cap_usd != cap:
            raise ValueError(f"Live runs require explicit --approve-cap-usd {cap:.2f}")
    elif approved_cap_usd is not None:
        raise ValueError("--approve-cap-usd is only for live runs")
    paths = reviewer_paths(config, mode)
    transport = {}
    if mode == "receipts":
        if not all((paths["receipts"] / file).is_file() for file in ("execution.json", "requests.jsonl")):
            raise ValueError("The receipts directory must contain execution.json and requests.jsonl")
        transport["receipts"] = paths["receipts"]
    elif mode == "live":
        if not paths["liveKeyFile"].is_file():
            raise ValueError("Live runs require the private .env.local configured by the reviewer setup")
        transport["live_key_file"] = paths["liveKeyFile"]
    else:
        transport["mock_jev"] = True
    run = Path(mkdtemp(prefix="scifact-mteb-", dir=paths["output"]))
    return EvidenceDeskSearch(run / mode, paths["model"], paths["bgePython"], **transport)


def model_meta(mode, config, approved_cap_usd=None):
    from mteb.models import ModelMeta

    return ModelMeta.create_empty().model_copy(update={
        "name": NAMES[mode],
        "revision": scifact_revision(mode),
        "loader": partial(load_scifact, config=config, approved_cap_usd=approved_cap_usd),
        "languages": ["eng-Latn"],
        "open_weights": False,
        "model_type": ["hybrid"],
        "embed_dim": None,
        "output_dtypes": None,
        "reference": "https://github.com/Futoro-Ai/smartfaqs-evidence-desk",
    })


def verified_pools(run, query_ids, corpus_ids):
    raw = (run / "retrieval/pools.json").read_bytes()
    pools = json.loads(raw)
    lock = json.loads((run / "retrieval/retrieval-lock.json").read_bytes())
    if (lock["pools_sha256"] != hashlib.sha256(raw).hexdigest() or lock["qrels_read"] is not False
            or lock["queries"] != len(query_ids) or lock["documents"] != len(corpus_ids)
            or pools.keys() != query_ids
            or any(len(pool) != 100 or len(set(pool)) != 100 or not set(pool) <= corpus_ids
                   for pool in pools.values())):
        raise ValueError("Candidate pools did not match the retrieval lock and indexed corpus")
    return pools, lock["pools_sha256"]


def verify_mock_retrieval(model):
    run = model.last_run
    queries = json.loads((run / "queries.json").read_bytes())
    query_ids = {q["_id"] for q in queries}
    execution = json.loads((run / "ranked/execution.json").read_bytes())
    if (len(queries) != 300 or len(query_ids) != 300 or len(model.ids) != 5183
            or execution["mode"] != "fake" or execution["qrels_read"] is not False
            or execution["cost_usd"] != 0 or execution["max_liability_usd"] != 0
            or execution["requests"] != execution["settled"]):
        raise ValueError("Expected a complete keyless mock run on all 300 SciFact queries")
    pools, pools_hash = verified_pools(run, query_ids, model.ids)
    first, second = queries[:2]
    changed_id, text, unseen_id = first["_id"], second["text"], "mock-unseen-id"
    if unseen_id in query_ids:
        raise ValueError("Mock probe must use an unseen query ID")
    probe = [{"id": key, "text": text} for key in (changed_id, unseen_id)]
    try:
        model.search(probe, top_k=100, top_ranked={changed_id: {"not-a-corpus-document": 1.0}})
    except ValueError as exc:
        if str(exc) != "Index the corpus first; full retrieval does not accept candidate pools":
            raise
    else:
        raise ValueError("Full retrieval accepted an external candidate list")
    model.search(probe, top_k=100)
    changed, _ = verified_pools(model.last_run, {changed_id, unseen_id}, model.ids)
    # Changing only the ID must not change retrieval. Changing the text must.
    if changed[changed_id] == pools[changed_id] or changed[changed_id] != pools[second["_id"]] \
            or changed[unseen_id] != changed[changed_id]:
        raise ValueError("Candidate generation did not follow the supplied query text")
    return {
        "verified": True, "queries": 300, "corpus_documents": 5183, "candidates_per_query": 100,
        "pools_sha256": pools_hash, "mock_requests": execution["requests"],
        "provider_calls": 0, "ranker_qrels_read": False, "changed_text_changed_pool": True,
        "same_text_unseen_id_same_pool": True, "external_candidate_list_rejected": True,
        "submission_result": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path, help="Local reviewer.json generated by benchmark:setup")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--mock-jev", dest="mode", action="store_const", const="mock",
                       help="Run all 300 queries with fake judgments and no key or receipts")
    modes.add_argument("--live", dest="mode", action="store_const", const="live",
                       help="Run full retrieval with JEV; may incur charges")
    parser.set_defaults(mode="receipts")
    parser.add_argument("--approve-cap-usd", type=float, help="Explicitly approve the pinned runner cap for --live")
    args = parser.parse_args()
    config = args.config.resolve()
    os.environ.update(HF_HUB_OFFLINE="1", HF_DATASETS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
                      TRANSFORMERS_OFFLINE="1")
    sys.addaudithook(deny_network)

    import mteb
    from mteb.models.model_implementations import MODEL_REGISTRY

    # MTEB 2.27.36 reads this registry; this entry lives only in the reviewer process.
    name = NAMES[args.mode]
    revision = scifact_revision(args.mode)
    MODEL_REGISTRY[name] = model_meta(args.mode, config, args.approve_cap_usd)
    try:
        model = mteb.get_model(name, revision=revision)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    result = model.work / "mteb-result.json"
    data = reviewer_paths(config, args.mode)["dataset"]
    score, hits = evaluate(data, result, search_model=model)
    if model.mode != "receipts":
        write_fresh_summary(data, model, score, hits)
        verification = verify_mock_retrieval(model) if model.mode == "mock" else {}
        if verification:
            with (model.work / "mock-verification.json").open("x") as file:
                json.dump(verification, file, indent=2)
        print(json.dumps({
            **verification, "model": name, "revision": revision, "result": str(result),
            "summary": str(model.work / "fresh-summary.json"), "submission_result": False,
        }))
        return
    lock = verify_offline(model, score, hits)
    verify_query_text(model)
    print(json.dumps({
        "verified": True, "model": name, "revision": revision, "queries": lock["queries"],
        "matched": lock["total_matched"], "ndcg_at_10": score["ndcg_at_10"], "hit1_5_10": hits,
        "ranking_sha256": lock["ranking_sha256"],
        "live_calls_this_replay": lock["live_calls_this_replay"],
        "changed_query_rejected": True, "novel_query_rejected": True,
        "submission_result": False, "result": str(result),
    }))


if __name__ == "__main__":
    main()
