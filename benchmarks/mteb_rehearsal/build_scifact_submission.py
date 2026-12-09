"""Build the local self-contained SciFact submission draft; never contact a provider."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from scifact_mteb import read_locked_run

BASE = Path(__file__).resolve().parent
RESULT = "results/EvidenceDesk__jev113-live/scifact-v1/"
# Exact identities of the original execution, not a later cached replay or projection.
PINS = {
    "execution.json": "cce613a0bf57b1c945ada4a4b51302452d25cd6c8b9c67135216090f9ae2b82f",
    "identity.json": "819efec0151b55e73c9fa4b35db825044be8548a279953b60949b24a6d6c4ee1",
    "rankings-locked.json": "0e87dc3c7aba6bbfdb6d1a26b743403c89bbb855d47c9fe9861570ee221e12d8",
    "requests.jsonl": "233de693c78808c4f01e4d4a4751c279ccbf26d93a864b56401fd4a44cbb2545",
    "mteb-result.json": "977b25babf7d4b74e4dcaebfce29aceff5fbdaa58c4f4537ff0bf0d37a0fd275",
}


def build(run, output):
    members = {"README.md": (BASE / "submission/README.md").read_bytes()}
    for name, digest in PINS.items():
        raw = (run / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError("Wrong source run or changed bytes: " + name)
        dest = RESULT + "SciFact.json" if name == "mteb-result.json" else "locked-run/" + name
        members[dest] = raw
    execution, rows, peak = read_locked_run(run)
    if len(rows) != 300 or peak != 7 or execution["requests"] != 5940:
        raise ValueError("Unexpected scope or usage")
    for name in ("scifact_mteb.py", "scifact_replay.py", "scifact_live.mjs", "scifact_dry_run.mjs",
                 "scifact_live_key.mjs", "scifact-live-limits.json", "scifact_progress.mjs",
                 "requirements.txt", "scifact300/recipe.json", "scifact300/judgments.json", "scifact300/evaluation.json"):
        members["repro/" + name] = (BASE / name).read_bytes()
    for name in ("LICENSE", "NOTICE"):
        members[name] = (BASE.parents[1] / name).read_bytes()
    members[RESULT + "model_meta.json"] = (BASE / "submission/model_meta.json").read_bytes()
    members["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(raw).hexdigest()}  {name}\n" for name, raw in sorted(members.items())
    ).encode()
    with ZipFile(output, "x", compression=ZIP_DEFLATED) as archive:
        for name, raw in sorted(members.items()):
            archive.writestr(name, raw)
    result = json.loads(members[RESULT + "SciFact.json"])
    print(f"{output}: {len(members)} files; native SciFact score {result['scores']['test'][0]['main_score']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("output", type=Path, help="New local zip file")
    args = parser.parse_args()
    build(args.run, args.output)
