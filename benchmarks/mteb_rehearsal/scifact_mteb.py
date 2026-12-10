"""Offline MTEB cross-check on the actual corpus, queries, and official qrels."""
import argparse
import csv
import hashlib
import io
import json
import os
import socket
import sys
from importlib.metadata import version
from pathlib import Path

from scifact_replay import load, run


def deny_network(event, args):
    if event in {"socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyaddr"} or (
            event in {"socket.connect", "socket.sendto"} and args[0].family in {socket.AF_INET, socket.AF_INET6}):
        raise RuntimeError("Network access is not permitted during the SciFact cross-check")


def read_locked_run(root):
    execution = json.loads((root / "execution.json").read_bytes())
    if (execution["mode"], execution["model"], execution["status"],
            execution["qrels_read"], execution["retries"]) != ("live", "jev-1.13.0", "COMPLETE", False, 0):
        raise ValueError("Not a complete locked JEV 1.13 run")
    raw = (root / "rankings-locked.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != execution["ranking_sha256"]:
        raise ValueError("Locked ranking integrity check failed")
    dispatch, receipts = {}, {}
    for line in (root / "requests.jsonl").read_bytes().splitlines():
        row = json.loads(line)
        seq = row["seq"]
        target = dispatch if row["event"] == "dispatch" else receipts
        if seq in target:
            raise ValueError("Duplicate request sequence")
        target[seq] = row
    if (dispatch.keys() != receipts.keys() or
            list(dispatch) != list(range(1, execution["requests"] + 1)) or
            execution["settled"] != execution["requests"] or execution["unknown_usage"] or
            execution["max_liability_usd"] > 10.60):
        raise ValueError("Incomplete request accounting or excess spend")
    starts = []
    for seq, row in dispatch.items():
        settled = receipts[seq]
        if any(row[k] != settled[k] for k in ("query_id", "stage", "sha256", "started_ms")):
            raise ValueError("Dispatch receipt identity changed")
        starts.append(row["started_ms"])
    peak = left = 0
    for i, start in enumerate(starts):
        while starts[left] <= start - 1000:
            left += 1
        peak = max(peak, i - left + 1)
    if peak > 7 or starts != sorted(starts):
        raise ValueError("Exceeded seven dispatches in a rolling second")
    if sum(r["usage"]["input_tokens"] for r in receipts.values()) != execution["input_tokens"]:
        raise ValueError("Input token totals do not match")
    if sum(r["usage"]["output_tokens"] for r in receipts.values()) != execution["output_tokens"]:
        raise ValueError("Output token totals do not match")
    return execution, json.loads(raw), peak


def evaluate(data, output, locked_run=None, *, search_model=None, cache=None):
    recipe = load("recipe")
    scope = recipe["dataset"]
    evaluator = recipe["mteb_crosscheck"]
    if output.exists() or output.is_symlink():
        raise FileExistsError(output)

    def pinned(name):
        raw = (data / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != scope["file_sha256"][name]:
            raise ValueError("Unexpected dataset revision: " + name)
        return raw.decode()

    docs = [json.loads(x) for x in pinned("corpus.jsonl").splitlines()]
    queries = [json.loads(x) for x in pinned("queries.jsonl").splitlines()]
    if search_model is not None:
        if locked_run:
            raise ValueError("Supply a search model or locked rankings, not both")
        orders = None
    elif locked_run:
        execution, rows, peak = read_locked_run(locked_run)
        orders = {q: row["orders"][-1] for q, row in rows.items()}
    else:
        _, _, trace = run()
        orders = {q: row["orders"]["pairwise"] for q, row in trace.items()}
    grades = {}
    tsv = pinned("qrels/test.tsv")
    for q, doc, relevance in list(csv.reader(io.StringIO(tsv), delimiter="\t"))[1:]:
        grades.setdefault(q, {})[doc] = int(relevance)
    if (len(grades) != scope["queries"] or len(docs) != scope["corpus_documents"]
            or (orders is not None and set(grades) != set(orders))):
        raise ValueError("Unexpected SciFact dataset")

    if (version("mteb") != evaluator["package_version"] or
            version("pytrec-eval-terrier") != evaluator["trec_evaluator_version"]):
        raise ValueError("Install the pinned benchmark requirements before running the cross-check")
    os.environ.update(HF_HUB_OFFLINE="1", HF_DATASETS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
                      TRANSFORMERS_OFFLINE="1")
    sys.addaudithook(deny_network)

    import mteb
    from datasets import Dataset
    from mteb.abstasks.retrieval_dataset_loaders import RetrievalSplitData
    from mteb.models.model_meta import ModelMeta

    class Replay:
        mteb_model_meta = ModelMeta.create_empty().model_copy(update={
            "name": "EvidenceDesk/jev113-live" if locked_run else "EvidenceDesk/frozen-judgment-replay",
            "revision": "scifact-v1"})

        def index(self, corpus, **_):
            self.ids = set(corpus["id"])

        def search(self, queries, *, top_k, **_):
            result = {}
            for q in queries["id"]:
                ids = orders[q]
                if not set(ids) <= self.ids:
                    raise ValueError("Unknown corpus document")
                result[q] = {doc: float(len(ids) - i) for i, doc in enumerate(ids[:top_k])}
            return result

    task = mteb.get_task(evaluator["task"])
    if (task.metadata.dataset["path"] != evaluator["dataset_id"] or
            task.metadata.dataset["revision"] != evaluator["dataset_revision"]):
        raise ValueError("Unexpected MTEB task dataset revision")
    task.dataset = {"default": {"test": RetrievalSplitData(
        corpus=Dataset.from_list([{"id": d["_id"], "title": d["title"], "text": d["text"]} for d in docs]),
        queries=Dataset.from_list([{"id": q["_id"], "text": q["text"]} for q in queries if q["_id"] in grades]),
        relevant_docs=grades, top_ranked=None)}}
    task.data_loaded = True
    if search_model is not None:
        from mteb.models import SearchProtocol

        if not isinstance(search_model, SearchProtocol):
            raise TypeError("Expected an MTEB SearchProtocol implementation")
    res, = mteb.evaluate(search_model if search_model is not None else Replay(), task, cache=cache, co2_tracker=False,
                         show_progress_bar=False, raise_error=True).task_results
    score = res.scores["test"][0]
    hits = [round(score["hit_rate_at_" + str(k)] * len(grades)) for k in (1, 5, 10)]
    if search_model is None and not locked_run and (
            hits != recipe["expected"]["all_300_replay"]["pairwise"]["hit1_5_10"] or
            round(score["ndcg_at_10"], 5) != evaluator["expected_native_ndcg_at_10"]):
        raise ValueError("MTEB cross-check failed")
    # Reserve a new local file; do not let the native writer overwrite an existing receipt.
    output.touch(exist_ok=False)
    res.to_disk(output)
    result = {"mode": "offline_mteb_scoring_of_live_run" if locked_run else "offline_mteb_crosscheck",
              "submission_result": False, "ndcg10": score["ndcg_at_10"],
              "ndcg_scale": "0-1", "hits": hits, "scoring_provider_calls": 0}
    if locked_run:
        result.update(benchmark_provider_calls=execution["requests"], rolling_peak_requests=peak,
                      ranking_sha256=execution["ranking_sha256"])
    if search_model is not None:
        result["mode"] = "mteb_search_protocol"
        result["search_transport"] = search_model.mode
    print(json.dumps(result))
    return score, hits


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="Local BEIR SciFact directory with corpus, queries, and test qrels")
    parser.add_argument("output", type=Path, help="New result JSON file")
    parser.add_argument("--locked-live", type=Path, help="Directory holding a complete live execution and locked rankings")
    args = parser.parse_args()
    evaluate(args.data, args.output, args.locked_live)
