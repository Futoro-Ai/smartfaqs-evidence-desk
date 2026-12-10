"""Run the installed SciFact benchmark with MTEB's local result cache."""

import argparse
import json
from pathlib import Path

from . import RESULTS, REVISION, TASK, make_search, model_meta, runtime_modules


def evaluate(config, work, *, mock=False, approved_cap=None, node="node"):
    import mteb

    model = make_search(config, work, mock=mock, approved_cap=approved_cap, node=node)
    model.mteb_model_meta = model_meta(mock=mock)
    loader, protocol = runtime_modules()
    dataset = loader.reviewer_paths(config, model.mode)["dataset"]
    cache = mteb.ResultCache(work / "mteb-cache")
    score, hits = loader.evaluate(dataset, work / "mteb-result.json", search_model=model, cache=cache)
    native_result = cache.get_task_result_path(TASK, model.mteb_model_meta)
    if any(not (native_result.parent / name).is_file() for name in RESULTS):
        raise ValueError("MTEB did not save all three native artifacts")
    native = json.loads(native_result.read_bytes())
    meta = json.loads(native_result.with_name("model_meta.json").read_bytes())
    settings = [json.loads(line) for line in native_result.with_name("run_settings.jsonl").read_bytes().splitlines()]
    if (native["scores"]["test"][0]["ndcg_at_10"] != score["ndcg_at_10"]
            or meta["name"] != model.mteb_model_meta.name or meta["revision"] != REVISION
            or meta["training_datasets"] != [TASK]
            or not any(s["task"] == TASK and "test" in s["splits"] and "default" in s["subsets"] for s in settings)):
        raise ValueError("MTEB cache artifacts do not identify this evaluation")
    protocol.write_fresh_summary(dataset, model, score, hits)
    print(json.dumps({
        "mode": "mock_jev_rehearsal" if mock else "fresh_mteb_evaluation",
        "model": meta["name"], "revision": meta["revision"], "ndcg_at_10": score["ndcg_at_10"],
        "hit1_5_10": hits, "native_artifacts": str(native_result.parent),
        "submission_result": False,
    }))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("work", type=Path, help="A new directory for this run")
    parser.add_argument("--node", default="node")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--mock-jev", action="store_true", help="Keyless non-submission rehearsal")
    mode.add_argument("--approve-cap-usd", metavar="AMOUNT", help="Explicit approval for one fresh live run")
    args = parser.parse_args()
    try:
        evaluate(args.config.resolve(strict=True), args.work.resolve(),
                 mock=args.mock_jev, approved_cap=args.approve_cap_usd, node=args.node)
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f"Evidence Desk benchmark: {error}\n")
