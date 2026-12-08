"""Counts for the local reviewer; no text, IDs, or judgments."""
import json
import os
from pathlib import Path


def report_progress(stage, done):
    target = os.environ.get("EVIDENCE_DESK_PROGRESS_FILE")
    if target:
        with Path(target).open("a") as stream:
            stream.write(json.dumps({"stage": stage, "done": done}) + "\n")
