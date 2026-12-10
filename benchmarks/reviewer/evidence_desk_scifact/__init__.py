"""Installable Evidence Desk SearchProtocol for the pinned SciFact recipe."""

from functools import lru_cache
import hashlib
import importlib
import json
import os
from pathlib import Path
import sys
from tempfile import mkdtemp

HERE = Path(__file__).resolve().parent
_MANIFEST = json.loads((HERE / "runtime-lock.json").read_bytes())
NAME = _MANIFEST["mteb_model_name"]
MOCK_NAME = "EvidenceDesk/scifact-search-mock"
REVISION = _MANIFEST["recipe_revision"]
TASK = "SciFact"
RUNTIME = HERE / "runtime"
BENCH = RUNTIME / "benchmarks/mteb_rehearsal"
RESULTS = ("SciFact.json", "model_meta.json", "run_settings.jsonl")


@lru_cache(maxsize=1)
def runtime_modules():
    for name, expected in _MANIFEST["files"].items():
        path = RUNTIME / name
        if path.resolve() != path or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f"Installed benchmark runtime checksum mismatch: {name}")
    names = ("scifact_mteb_loader", "scifact_search_protocol",
             "scifact_mteb", "scifact_replay", "scifact_progress")
    for name in names:
        existing = sys.modules.get(name)
        if existing is not None and getattr(existing, "__file__", None) != str(BENCH / f"{name}.py"):
            raise ImportError("An unrelated SciFact runner is already loaded")
    # The frozen adapter's imports are relative to its original runtime directory.
    sys.path.insert(0, str(BENCH))
    try:
        return importlib.import_module("scifact_mteb_loader"), importlib.import_module("scifact_search_protocol")
    finally:
        sys.path.remove(str(BENCH))


def make_search(config, work, *, mock=False, approved_cap=None, node="node"):
    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        raise ValueError("The benchmark runner is local only")
    if mock and approved_cap is not None:
        raise ValueError("A mock run must not approve spend")
    limits = json.loads((BENCH / "scifact-live-limits.json").read_bytes())
    if not mock and approved_cap != f"{limits['meteredBudgetUsd']:.2f}":
        raise ValueError("A live run requires explicit approval of the pinned metering cap")
    loader, runtime = runtime_modules()
    paths = loader.reviewer_paths(config, "mock" if mock else "live")
    if not mock and not paths["liveKeyFile"].is_file():
        raise ValueError("A live run requires the reviewer's private local key file")
    return runtime.EvidenceDeskSearch(
        work, paths["model"], paths["bgePython"], mock_jev=mock,
        live_key_file=None if mock else paths["liveKeyFile"], node=node,
    )


def load_evidence_desk(model_name, revision=None, *, device=None):
    """MTEB registry entry point; no local checkout or credentials in model kwargs."""
    if (model_name, revision) != (NAME, REVISION) or device not in (None, "cpu"):
        raise ValueError("Select the pinned SciFact retrieval model on CPU")
    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        raise ValueError("The benchmark runner is local only")
    approved_cap = os.environ.get("EVIDENCE_DESK_MTEB_APPROVE_CAP_USD")
    limits = json.loads((BENCH / "scifact-live-limits.json").read_bytes())
    if approved_cap != f"{limits['meteredBudgetUsd']:.2f}":
        raise ValueError("A live run requires explicit approval of the pinned metering cap")
    config = os.environ.get("EVIDENCE_DESK_REVIEW_CONFIG")
    if not config or not Path(config).is_absolute():
        raise ValueError("Point EVIDENCE_DESK_REVIEW_CONFIG to an absolute reviewer config")
    loader, _ = runtime_modules()
    paths = loader.reviewer_paths(Path(config), "live")
    work = Path(mkdtemp(prefix="scifact-mteb-", dir=paths["output"])) / "live"
    return make_search(Path(config), work, approved_cap=approved_cap)


def model_meta(*, mock=False):
    from mteb.models import ModelMeta

    return ModelMeta.create_empty().model_copy(update={
        "name": MOCK_NAME if mock else NAME,
        "revision": REVISION,
        "loader": None if mock else load_evidence_desk,
        "languages": ["eng-Latn"],
        "model_type": ["hybrid"],
        "framework": ["PyTorch", "API"],
        "open_weights": False,
        "training_datasets": {TASK},
        "reference": "https://github.com/Futoro-Ai/smartfaqs-evidence-desk/tree/"
                     "7083d7cd2c71a22d855e87e4a7ef2e90e71aa3c6/benchmarks/mteb_rehearsal",
    })
