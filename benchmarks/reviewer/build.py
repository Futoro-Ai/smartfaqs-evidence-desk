"""Build a benchmark-only wheel without mutating the checkout."""

import argparse
import base64
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
PACKAGE = "evidence_desk_scifact"
MAX_TARBALL = 8 * 1024 * 1024


def copy_zod(runtime):
    pin = json.loads((REPO / "package-lock.json").read_bytes())["packages"]["node_modules/zod"]
    url = f"https://registry.npmjs.org/zod/-/zod-{pin['version']}.tgz"
    if url != pin["resolved"]:
        raise ValueError("Unexpected source for the locked Zod distribution")
    with TemporaryDirectory(prefix="evidence-desk-npm-") as temporary:
        subprocess.run(["npm", "pack", url, "--ignore-scripts", "--prefer-offline", "--silent",
                        "--pack-destination", temporary], check=True, timeout=90)
        tarball = Path(temporary) / f"zod-{pin['version']}.tgz"
        if tarball.stat().st_size > MAX_TARBALL:
            raise ValueError("Zod distribution exceeds the expected size limit")
        raw = tarball.read_bytes()
    digest = "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode("ascii")
    if digest != pin["integrity"]:
        raise ValueError("Zod distribution integrity mismatch")
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
        for item in archive:
            if item.isdir():
                continue
            path = PurePosixPath(item.name)
            if not item.isfile() or path.parts[:1] != ("package",) or ".." in path.parts:
                raise ValueError("Unsafe path in the locked Zod distribution")
            target = runtime.joinpath("node_modules", "zod", *path.parts[1:])
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as source, target.open("xb") as output:
                shutil.copyfileobj(source, output)


def build(output):
    output = output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((HERE / "runtime-lock.json").read_bytes())
    with TemporaryDirectory(prefix="evidence-desk-wheel-") as temporary:
        stage = Path(temporary)
        package = stage / PACKAGE
        runtime = package / "runtime"
        package.mkdir()
        shutil.copyfile(HERE / "pyproject.toml", stage / "pyproject.toml")
        shutil.copyfile(HERE / "README.md", stage / "README.md")
        shutil.copyfile(REPO / "LICENSE", stage / "LICENSE")
        (stage / "NOTICE").write_text(
            "Evidence Desk includes the Zod JavaScript runtime (MIT); its license "
            "is included under runtime/node_modules/zod/LICENSE.\n",
            encoding="utf-8",
        )
        for source in (HERE / PACKAGE).glob("*.py"):
            shutil.copyfile(source, package / source.name)
        for name, expected in manifest["files"].items():
            source = REPO / name
            raw = source.read_bytes()
            if source.resolve() != source or hashlib.sha256(raw).hexdigest() != expected:
                raise ValueError(f"Pinned runner file changed: {name}")
            target = runtime / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(raw)
        copy_zod(runtime)
        shutil.copyfile(HERE / "runtime-lock.json", package / "runtime-lock.json")
        subprocess.run(["uv", "build", "--quiet", "--wheel", "--out-dir", str(output), str(stage)], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Directory for the built wheel")
    build(parser.parse_args().output)
