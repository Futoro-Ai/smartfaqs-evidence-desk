"""Guard the portable offline replay, tie order and missing/abstaining pair behavior."""
import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scifact_replay import HERE, PINS, load, rank, run


class SciFactReplayTest(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("SCIFACT_DRY_RUN_REPORT"), "no saved dry-run report")
    def test_dry_run_rankings_and_transport_boundary(self):
        report = json.loads(Path(os.environ["SCIFACT_DRY_RUN_REPORT"]).read_bytes())
        key = load("evaluation")
        self.assertEqual(report["live_reproduction"], "NOT_RUN")
        self.assertEqual(report["provider_calls"], 0)
        self.assertEqual(report["max_retries"], 0)
        self.assertEqual(report["max_requests_per_second"], 7)
        self.assertFalse(report["qrels_read"])
        self.assertEqual(report["exact_archived_request_hashes"], 5922)
        self.assertEqual(report["rows"].keys(), key.keys())
        for query, row in report["rows"].items():
            self.assertEqual(row["digests"], key[query]["stages"], query)
            self.assertEqual(row["pairwise_fallback"], key[query]["fallback"][1], query)

    def test_all_rebuilt_and_accounted_for(self):
        result, detail, trace = run()
        self.assertEqual(result["exact_stage_rankings"], 900)
        self.assertEqual(result["exact_pair_fallbacks"], 20)
        self.assertEqual(result["stages"]["pairwise"]["hit1_5_10"], [216, 272, 287])
        self.assertAlmostEqual(result["stages"]["pairwise"]["ndcg10"], 83.13190760395318, places=10)
        self.assertEqual(sum(x["pairwise_fallback"] for x in trace.values()), 20)
        self.assertEqual(sum(result["71_used_tournament"].values()), 65)
        self.assertEqual(result["71_used_tournament"].get("gold_preferred", 0), 0)
        self.assertEqual(len(detail["outside_top10"]), 13)

    def test_abstention_and_incomplete_pairs(self):
        row = copy.deepcopy(next(iter(load("judgments").values())))
        for pair in row["pairs"]:
            pair[2:] = ["equal", "equal"]
        orders, _, fallback = rank(row)
        self.assertEqual(orders[1], orders[2])
        self.assertFalse(fallback)
        row["pairs"][0][2] = "abstain"
        orders, _, fallback = rank(row)
        self.assertTrue(fallback)
        self.assertEqual(orders[1], orders[2])
        row["pairs"].pop()
        with self.assertRaises(ValueError):
            rank(row)

    def test_portable_and_no_network(self):
        # Run in isolation with only the reviewer files and standard library.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(HERE, root / HERE.name)
            shutil.copy(HERE.parent / "scifact_replay.py", root)
            guard = ("import runpy,sys; "
                     "sys.addaudithook(lambda event,args: sys.exit(87) if event.startswith('socket.') else None); "
                     "sys.argv=['scifact_replay.py','--out','report']; "
                     "runpy.run_path('scifact_replay.py',run_name='__main__')")
            raw = subprocess.check_output([sys.executable, "-IBS", "-c", guard], cwd=root,
                                          env={"LC_ALL": "C"}, text=True)
            report = root / "report"
            review = json.loads((report / "review.json").read_bytes())
            self.assertEqual(review["summary"], json.loads(raw))
            self.assertEqual(review["summary"]["provider_calls"], 0)
            self.assertEqual(review["mode"], "cached_judgment_replay")
            self.assertEqual(review["live_reproduction"], "NOT_RUN")
            self.assertFalse(review["submission_result"])
            self.assertTrue(review["recipe"]["disclosure"]["prior_benchmark_inspection"])
            self.assertEqual(review["recipe_sha256"], PINS["recipe"])
            self.assertTrue(all((report / file).is_file() for file in review["artifacts"].values()))
            stages = json.loads((report / "stages.json").read_bytes())
            final = json.loads((report / "rankings.json").read_bytes())
            self.assertEqual({q: x["orders"]["pairwise"] for q, x in stages.items()}, final)
            self.assertEqual(sum(x["pairwise_fallback"] for x in stages.values()), 20)
            with (root / "scifact300" / "recipe.json").open("ab") as f:
                f.write(b" ")
            reject = subprocess.run([sys.executable, "-IBS", "-c", guard], cwd=root,
                                    env={"LC_ALL": "C"}, capture_output=True, text=True)
            self.assertNotEqual(reject.returncode, 0)
            self.assertIn("Frozen input changed: recipe", reject.stderr)


if __name__ == "__main__":
    unittest.main()
