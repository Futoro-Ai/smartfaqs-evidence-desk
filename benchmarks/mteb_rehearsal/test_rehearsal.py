"""Run as a script in a fresh Python process to guard networking before imports."""
import json
import math
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

outbound_attempts = []


def deny_network(event, args):
    if event == "socket.getaddrinfo" or (
        event in {"socket.connect", "socket.sendto"} and
        args[0].family in {socket.AF_INET, socket.AF_INET6}
    ):
        outbound_attempts.append(event)
        raise AssertionError("The fixture attempted to use the network")


if __name__ == "__main__":
    sys.addaudithook(deny_network)

from rehearsal import FixtureTask, run


class RehearsalTest(unittest.TestCase):
    def test_real_evaluator_and_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "first"
            report = run(out)
            self.assertEqual(json.loads((out / "run.json").read_text()), report)
            result = json.loads((out / report["evaluator_artifact"]).read_text())
            self.assertEqual(result["task_name"], "EvidenceDeskRehearsal")
            self.assertAlmostEqual(report["value"], (1 + 1 / math.log2(3)) / 2, places=5)
            self.assertEqual(report["value"], result["scores"]["test"][0]["ndcg_at_10"])
            self.assertFalse(report["submission_result"])
            self.assertEqual((report["provider_calls"], report["provider_cost_usd"]), (0, 0))
            with self.assertRaises(FileExistsError):
                run(out)
            for key, stages in report["queries"].items():
                self.assertEqual([s["stage"] for s in stages],
                                 ["retrieve", "score_abstracts", "select_sources", "pairwise_order"])
                for stage in stages:
                    self.assertEqual(set(stage["order"]), {key + str(i) for i in range(4)})
                self.assertEqual(stages[-1]["fallback"], key == "V")
            self.assertEqual(report["queries"]["A"][-1]["order"][0], "A3")
            self.assertEqual(report["queries"]["V"][-1]["order"], ["V2", "V3", "V1", "V0"])

            original_load = FixtureTask.load_data
            def change_answer_key(task, **kwargs):
                original_load(task, **kwargs)
                task.dataset["default"]["test"]["relevant_docs"] = {"A": {"A0": 1}, "V": {"V0": 1}}
            with patch.object(FixtureTask, "load_data", change_answer_key):
                alternate = run(Path(tmp) / "alternate")
            self.assertLess(alternate["value"], report["value"])
            for key in ("A", "V"):
                self.assertEqual([s["order"] for s in alternate["queries"][key]],
                                 [s["order"] for s in report["queries"][key]])
            self.assertEqual(outbound_attempts, [])


if __name__ == "__main__":
    unittest.main()
