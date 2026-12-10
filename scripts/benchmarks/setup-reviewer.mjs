import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync, constants, existsSync, fchmodSync, fstatSync, lstatSync, mkdirSync,
  mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scifactReceiptHashes } from "../../benchmarks/mteb_rehearsal/scifact_receipt_replay.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const template = new URL("../../.env.example", import.meta.url);
const archiveUrl = "https://github.com/Futoro-Ai/smartfaqs-evidence-desk/releases/download/scifact-review-v1/evidence-desk-scifact-review-v1.zip";
const archiveSha256 = "494a020a8c5d22bf5a839bef87aafb6a05b9b208d17098faa6b209a27702f2e9";
const archiveLimit = 2 * 1024 * 1024;
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const env = { ...process.env, TYPESAFE_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1", HF_HUB_DISABLE_TELEMETRY: "1" };

export function prepareKeyFile(directory) {
  const path = join(directory, ".env.local");
  try {
    writeFileSync(path, readFileSync(template), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  // Preserve existing bytes and check the opened file before changing permissions.
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.uid !== process.getuid() || file.nlink !== 1) {
      throw new Error(".env.local must be a regular file owned by the current user, not a link.");
    }
    if ((file.mode & 0o777) !== 0o600) fchmodSync(fd, 0o600);
  } finally {
    closeSync(fd);
  }
  return path;
}

function run(bin, args) {
  execFileSync(bin, args, { cwd: root, env, stdio: "inherit" });
}

function verifyFiles(directory, pins) {
  for (const [name, sha] of Object.entries(pins)) {
    const file = join(directory, name);
    if (!lstatSync(file).isFile() || sha256(readFileSync(file)) !== sha) {
      throw new Error("Local benchmark checksum mismatch: " + file);
    }
  }
}

async function prepareVerifiedDirectory(directory, pins, populate) {
  if (!existsSync(directory)) {
    const temporary = mkdtempSync(directory + ".setup-");
    try {
      await populate(temporary);
      verifyFiles(temporary, pins);
      renameSync(temporary, directory);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  } else {
    verifyFiles(directory, pins);
  }
}

async function prepareReceipts(directory) {
  await prepareVerifiedDirectory(directory, scifactReceiptHashes, async temporary => {
    const response = await fetch(archiveUrl, { signal: AbortSignal.timeout(60_000) });
    const url = new URL(response.url);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (!response.ok || !response.body || url.protocol !== "https:" ||
        !["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(url.hostname) ||
        length > archiveLimit) {
      await response.body?.cancel();
      throw new Error("Could not download the pinned SciFact reviewer archive.");
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > archiveLimit) throw new Error("SciFact reviewer archive exceeds its size limit.");
      chunks.push(chunk);
    }
    const archive = Buffer.concat(chunks, size);
    if (sha256(archive) !== archiveSha256) throw new Error("SciFact reviewer archive checksum mismatch.");
    const zip = join(temporary, "reviewer.zip");
    writeFileSync(zip, archive, { flag: "wx", mode: 0o600 });
    for (const name of Object.keys(scifactReceiptHashes)) {
      const bytes = execFileSync("unzip", ["-p", zip, "locked-run/" + name], { env, maxBuffer: 16 * 1024 * 1024 });
      writeFileSync(join(temporary, name), bytes, { flag: "wx", mode: 0o600 });
    }
    rmSync(zip);
  });
}

function preparePython(work, bench, name, version, requirements) {
  const venv = join(work, name);
  const python = join(venv, "bin", "python");
  if (!existsSync(python)) run("uv", ["venv", "--python", version, venv]);
  run("uv", ["--quiet", "pip", "install", "--python", python, "-r", join(bench, requirements)]);
  return python;
}

function installReviewerPackage(work, python) {
  const wheels = mkdtempSync(join(work, ".wheel-"));
  try {
    run(python, ["-B", join(root, "benchmarks/reviewer/build.py"), wheels]);
    const files = readdirSync(wheels).filter((file) => file.endsWith(".whl"));
    if (files.length !== 1 || !/^smartfaqs_evidence_desk_scifact-.+\.whl$/.test(files[0])) {
      throw new Error("Expected exactly one local Evidence Desk wheel.");
    }
    run("uv", ["pip", "install", "--python", python, "--reinstall", "--no-deps", join(wheels, files[0])]);
  } finally {
    rmSync(wheels, { recursive: true, force: true });
  }
}

async function setup(args) {
  const searchOnly = args.length === 1 && args[0] === "--search-only";
  const officialOnly = args.length === 1 && args[0] === "--official-only";
  if (args.length && !searchOnly && !officialOnly) {
    throw new Error("Usage: npm run benchmark:setup -- [--search-only | --official-only]");
  }
  if (process.env.VERCEL || process.env.VERCEL_ENV || !process.getuid) {
    throw new Error("Benchmark setup is local-only and requires macOS or Linux.");
  }
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18)) throw new Error("Use Node.js 22.18 or newer.");
  if (!searchOnly) run("uv", ["--version"]);
  const liveKeyFile = prepareKeyFile(root);
  run(process.execPath, [join(root, "scripts/benchmarks/prepare-beir-scifact.mjs")]);

  if (!searchOnly) {
    const work = join(root, ".local/benchmarks/reviewer");
    const bench = join(root, "benchmarks/mteb_rehearsal");
    const model = join(work, "bge-model");
    const receipts = join(work, "receipts");
    mkdirSync(work, { recursive: true, mode: 0o700 });
    if (!officialOnly) {
      console.log("Preparing the pinned replay receipts.");
      await prepareReceipts(receipts);
    }
    console.log("Preparing the Python environments. The first install may take a few minutes.");
    const bgePython = preparePython(work, bench, "bge", "3.11", "semantic-requirements.lock.txt");
    const mtebPython = preparePython(work, bench, "mteb", "3.12", "requirements.txt");
    installReviewerPackage(work, mtebPython);
    const modelManifest = join(bench, "semantic-model.v1.json");
    const pins = JSON.parse(readFileSync(modelManifest, "utf8")).fileSha256;
    console.log("Verifying or downloading the pinned BGE model.");
    await prepareVerifiedDirectory(model, pins, temporary => run(bgePython, [
      "-c", [
        "import json, sys",
        "from huggingface_hub import snapshot_download",
        "p = json.load(open(sys.argv[1]))",
        "snapshot_download(p['repository'], revision=p['revision'], allow_patterns=list(p['fileSha256']),",
        "                  local_dir=sys.argv[2], token=False)",
      ].join("\n"), modelManifest, temporary,
    ]));
    const output = join(homedir(), ".local/state/evidence-desk/runs");
    mkdirSync(output, { recursive: true, mode: 0o700 });
    const dir = lstatSync(output);
    if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077)) {
      throw new Error("Benchmark run directory must be private and owned by the current user: " + output);
    }
    const dataset = join(root, ".local/benchmarks/beir-scifact/data");
    const config = { dataset, model, mtebPython, bgePython, output, liveKeyFile,
      ...(!officialOnly ? { receipts } : {}) };
    const temporary = mkdtempSync(join(work, ".config-"));
    try {
      const path = join(temporary, "reviewer.json");
      writeFileSync(path, JSON.stringify(config, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      renameSync(path, join(work, "reviewer.json"));
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }

  run("npm", ["run", "build"]);
  console.log("Local setup complete. " + (searchOnly
    ? "Set TYPESAFE_API_KEY in .env.local for interactive SciFact search."
    : "Leave .env.local blank for replay, or set TYPESAFE_API_KEY in it for live runs and interactive search."));
  console.log("Run npm run benchmark:reviewer, then open http://127.0.0.1:3113/benchmarks.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await setup(process.argv.slice(2));
  } catch (error) {
    console.error("Benchmark setup: " + error.message);
    process.exitCode = 1;
  }
}
