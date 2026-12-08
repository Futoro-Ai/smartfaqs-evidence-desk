"""Offline fixture only. No live provider, token, or SciFact data is used."""
import argparse
import json
import os
import re
from importlib.metadata import version
from itertools import combinations
from pathlib import Path
from time import perf_counter

os.environ.update(HF_HUB_OFFLINE="1", HF_DATASETS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")

import mteb
from datasets import Dataset
from mteb.abstasks.retrieval import AbsTaskRetrieval
from mteb.abstasks.retrieval_dataset_loaders import RetrievalSplitData
from mteb.abstasks.task_metadata import TaskMetadata
from mteb.models.model_meta import ModelMeta


class FixtureTask(AbsTaskRetrieval):
    metadata = TaskMetadata(
        name="EvidenceDeskRehearsal", description="Synthetic retrieval integration fixture.",
        reference="https://github.com/Futoro-Ai/smartfaqs-evidence-desk",
        dataset={"path": "local-synthetic", "revision": "fixture-v1"},
        type="Retrieval", category="t2t", main_score="ndcg_at_10",
        eval_splits=["test"], eval_langs=["eng-Latn"],
    )

    def load_data(self, **kwargs):
        docs, queries = [], []
        for key, subject, detail in [
            ("A", "amber valve", "measured"), ("V", "violet seal", "recorded")
        ]:
            queries.append({"id": key, "text": subject})
            for n, (title, body) in enumerate([
                (subject, "Note: general maintenance."),
                (subject, f"Protocol: {subject} inspection."),
                (subject, f"Observation: {subject} listed."),
                (subject.split()[0], f"Observation: {detail} {subject}."),
            ]):
                docs.append({"id": f"{key}{n}", "title": title, "text": body})
        self.dataset = {"default": {"test": RetrievalSplitData(
            queries=Dataset.from_list(queries), corpus=Dataset.from_list(docs),
            relevant_docs={"A": {"A3": 1}, "V": {"V3": 1}}, top_ranked=None,
        )}}
        self.data_loaded = True


def words(text):
    return set(re.findall(r"[a-z]+", text.lower()))


class FixtureSearch:
    """Deterministic stand-in judgments, not the released hybrid/JEV ranker."""
    mteb_model_meta = ModelMeta.create_empty().model_copy(update={
        "name": "EvidenceDesk/fixture-only", "revision": "fixture-v1",
    })

    def __init__(self):
        self.steps = {}

    def index(self, corpus, **kwargs):
        self.docs = {row["id"]: (row["title"], row["text"]) for row in corpus}

    def search(self, queries, *, top_k, top_ranked=None, **kwargs):
        if top_ranked is not None:
            raise ValueError("Fixture expects retrieval, not supplied candidate ranks")
        results = {}
        for row in queries:
            qid, terms = row["id"], words(row["text"])
            steps = self.steps[qid] = []
            start = perf_counter()

            def record(stage, explanation, order, **fields):
                nonlocal start
                now = perf_counter()
                steps.append(dict(stage=stage, explanation=explanation, order=list(order),
                                  elapsed_ms=round((now-start)*1000, 3), **fields))
                start = now

            matches = [d for d, (title, body) in self.docs.items()
                       if terms & words(title + " " + body)]
            candidates = sorted(matches, key=lambda d: (
                -len(terms & words(self.docs[d][0])), d))[:4]
            record("retrieve", "Keep up to four matching documents; prefer title overlap.", candidates)

            scores = {d: len(terms & words(self.docs[d][1])) for d in candidates}
            scored = sorted(candidates, key=scores.get, reverse=True)
            record("score_abstracts", "Fake score: count distinct query words in each body.",
                   scored, scores=scores)

            grades = {d: int(self.docs[d][1].startswith("Observation:")) for d in scored}
            sources = sorted(scored, key=grades.get, reverse=True)
            selected = sources[:3]
            record("select_sources", "Prefer observations, retain incoming ties, select three.",
                   sources, grades=grades, selected=selected)

            def prefer(first, second):
                def quality(d):
                    return grades[d], int("measured" in words(self.docs[d][1])), scores[d]
                return first if quality(first) > quality(second) else (
                    second if quality(second) > quality(first) else None)

            wins = dict.fromkeys(selected, 0)
            undecided = 0
            for left, right in combinations(selected, 2):
                a, b = prefer(left, right), prefer(right, left)
                if a is None or a != b:
                    undecided += 1
                else:
                    wins[a] += 1
            head = selected if undecided else sorted(selected, key=wins.get, reverse=True)
            final = (head + sources[3:])[:top_k]
            record("pairwise_order", "Compare both orientations; any abstention restores source order.",
                   final, abstained_pairs=undecided, fallback=bool(undecided), wins=wins)
            results[qid] = {d: float(len(final)-i) for i, d in enumerate(final)}
        return results


def run(out):
    # Refuse overwrites, including accidental reuse of an incomplete receipt.
    out.mkdir(parents=True, exist_ok=False)
    search = FixtureSearch()
    model_result = mteb.evaluate(search, FixtureTask(), cache=None, co2_tracker=False,
                                 show_progress_bar=False, raise_error=True)
    result, = model_result.task_results
    result.to_disk(out / "mteb-result.json")
    report = dict(schema_version=1, mode="synthetic_offline_rehearsal",
                  submission_result=False, mteb_version=version("mteb"),
                  provider_calls=0, provider_cost_usd=0, queries=search.steps,
                  metric="ndcg_at_10", value=result.scores["test"][0]["ndcg_at_10"],
                  evaluator_artifact="mteb-result.json")
    (out / "run.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="A new output directory")
    report = run(parser.parse_args().out)
    print(f"Fixture only: nDCG@10={report['value']}; no provider calls; USD 0.")
