import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { z } from "zod";

import { stageScoreSchema, stages, type ReplayRun, type ReplayStatus, type StageCounts } from "./contracts";
import { livePlan } from "./live-contracts";

const maxRuntime = 30 * 60_000;
const verificationSchema = z.object({
  mode: z.literal("offline_exact_request_judgment_replay"),
  queries: z.literal(300),
  candidates_per_query: z.literal(100),
  matched: z.object({ full_text: z.literal(1899), source_grade: z.literal(601), pairwise: z.literal(3440) }),
  total_matched: z.literal(5940),
  missing: z.literal(0),
  unused: z.literal(0),
  live_calls_this_replay: z.literal(0),
  qrels_read: z.literal(false),
  altered_request_rejected: z.literal(true),
  changed_query_rejected: z.literal(true),
  novel_query_rejected: z.literal(true),
  submission_result: z.literal(false),
  ranking_sha256: z.literal("0e87dc3c7aba6bbfdb6d1a26b743403c89bbb855d47c9fe9861570ee221e12d8"),
  regenerated_test_pools_sha256: z.literal("4da669e6b718ee4fb4c3c3ef59b98b6c923dcb3daa75c3c85d55b4f851d56ce9"),
  ndcg_at_10: z.literal(0.83424),
  hit1_5_10: z.tuple([z.literal(219), z.literal(271), z.literal(286)]),
  stage_scores: stageScoreSchema,
});
const path = z.string().refine(isAbsolute);
const configSchema = z.strictObject({
  dataset: path, model: path, mtebPython: path, bgePython: path, output: path,
  receipts: path.optional(), liveKeyFile: path.optional(),
});
export type ReviewerConfig = z.infer<typeof configSchema>;
type ReplayConfig = ReviewerConfig & { receipts: string };
type Job = { run: ReplayRun; dir: string; started: number };
// Next bundles the two route handlers separately in the same local process.
const processState = globalThis as typeof globalThis & { evidenceDeskOfflineReplay?: Job };

export function isReviewerOrigin(request: Request, port: string, requireOrigin: boolean): boolean {
  const host = "127.0.0.1:" + port;
  const origin = "http://" + host;
  const supplied = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  // The launcher binds loopback. Next may synthesize the Request URL internally.
  return request.headers.get("host") === host &&
    (supplied === origin || (!requireOrigin && supplied === null)) &&
    (site === null || site === "same-origin" || site === "none");
}

export function readSmallFile(path: string, maxBytes: number): string {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error("invalid_local_artifact");
  return readFileSync(path, "utf8");
}

export function localReviewerPort(): string | undefined {
  const port = process.env.EVIDENCE_DESK_REVIEW_PORT;
  if (!process.env.VERCEL && !process.env.VERCEL_ENV && port &&
      /^[1-9][0-9]{3,4}$/.test(port) && Number(port) >= 1024 && Number(port) <= 65535) return port;
}

export function reviewerConfigAccess(request: Request, requireOrigin = false) {
  const file = process.env.EVIDENCE_DESK_REVIEW_CONFIG;
  const port = localReviewerPort();
  if (!file || !port) return { allowed: false, status: 404 } as const;
  if (!isReviewerOrigin(request, port, requireOrigin)) return { allowed: false, status: 403 } as const;
  try {
    const config = configSchema.parse(JSON.parse(readSmallFile(file, 4096)));
    config.output = realpathSync(config.output);
    const outputFromRepo = relative(realpathSync(process.cwd()), config.output);
    const outside = isAbsolute(outputFromRepo) || outputFromRepo === ".." || outputFromRepo.startsWith("../") ||
      outputFromRepo.startsWith("..\\");
    if (!outside || !statSync(config.output).isDirectory()) throw new Error("invalid_output");
    return { allowed: true, config, origin: "http://127.0.0.1:" + port } as const;
  } catch {
    return { allowed: false, status: 404 } as const;
  }
}

export function reviewerAccess(request: Request, requireOrigin = false) {
  const access = reviewerConfigAccess(request, requireOrigin);
  if (!access.allowed) return access;
  const { receipts } = access.config;
  return receipts ? { ...access, config: { ...access.config, receipts } }
    : { allowed: false, status: 404 } as const;
}

export function launchReviewer(config: ReviewerConfig, dir: string, mode:
  { receipts: string } | { liveKeyFile: string; approvedKeyIdentity: string }) {
  mkdirSync(dir, { mode: 0o700 });
  const log = openSync(join(dir, "runner.log"), "wx", 0o600);
  try {
    const grouped = process.platform !== "win32";
    const live = "liveKeyFile" in mode;
    const work = join(dir, live ? "live" : "replay");
    const snapshot = join(dir, "reviewer.json");
    if (live) writeFileSync(snapshot, JSON.stringify({ ...config, liveKeyFile: mode.liveKeyFile }), { flag: "wx", mode: 0o600 });
    const args = live
      ? ["-BP", "-m", "evidence_desk_scifact", snapshot, work, "--node", process.execPath,
          "--approve-cap-usd", livePlan.budgetUsd.toFixed(2)]
      : ["-B", join(process.cwd(), "benchmarks/mteb_rehearsal/scifact_search_protocol.py"),
          config.dataset, config.model, config.bgePython, work, "--node", process.execPath, "--receipts", mode.receipts];
    const child = spawn(config.mtebPython, args, {
      cwd: process.cwd(), stdio: ["ignore", log, log], detached: grouped,
      env: { NODE_ENV: "production", PATH: process.env.PATH, HOME: dir, TMPDIR: dir,
        HF_HUB_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", HF_HUB_DISABLE_TELEMETRY: "1", TRANSFORMERS_OFFLINE: "1",
        EVIDENCE_DESK_PROGRESS_FILE: join(dir, "progress.jsonl"),
        ...(live ? { EVIDENCE_DESK_CANCEL_FILE: join(dir, "cancel"),
          EVIDENCE_DESK_LIVE_KEY_ID: mode.approvedKeyIdentity } : {}) },
    });
    function stop() {
      if (!child.pid) return;
      try {
        if (grouped) process.kill(-child.pid, "SIGKILL");
        else child.kill();
      } catch {
        // The process may already have exited.
      }
    }
    return { child, stop, work };
  } finally {
    closeSync(log);
  }
}

export function progressCounts(raw: string): StageCounts {
  const counts = Object.fromEntries(stages.map(({ id }) => [id, 0])) as StageCounts;
  // Ignore the last fragment if the child is in the middle of an append.
  for (const line of raw.split("\n").slice(0, -1)) {
    try {
      const { stage, done } = JSON.parse(line);
      const definition = stages.find(({ id }) => id === stage);
      if (definition && Number.isInteger(done) && done > counts[definition.id] && done <= definition.total) {
        counts[definition.id] = done;
      }
    } catch {
      // A progress record never serves as a verification receipt.
    }
  }
  return counts;
}

export function verifiedResult(raw: string): NonNullable<ReplayRun["result"]> {
  const receipt = verificationSchema.parse(JSON.parse(raw));
  const score = { ndcg10: receipt.ndcg_at_10, hits: receipt.hit1_5_10 };
  const pairwise = receipt.stage_scores.pairwise;
  if (pairwise.ndcg10 !== score.ndcg10 || pairwise.hits.some((hit, i) => hit !== score.hits[i])) {
    throw new Error("stage_score_mismatch");
  }
  return { score, stageScores: receipt.stage_scores, matchedHashes: receipt.total_matched,
    providerCalls: receipt.live_calls_this_replay, controlsPassed: 2 };
}

export function replayStatus(runId?: string): ReplayStatus {
  const job = processState.evidenceDeskOfflineReplay;
  if (!job || (runId && job.run.id !== runId)) return { available: true, run: null };
  if (job.run.state === "running") {
    job.run.elapsedSeconds = Math.floor((Date.now() - job.started) / 1000);
    try {
      job.run.counts = progressCounts(readSmallFile(join(job.dir, "progress.jsonl"), 32 * 1024));
    } catch {
      // The first progress record may not have been written yet.
    }
  }
  return { available: true, run: job.run };
}

export function startReplay(config: ReplayConfig): ReplayStatus {
  if (processState.evidenceDeskOfflineReplay?.run.state === "running") return replayStatus();
  const id = randomUUID();
  const dir = join(config.output, id);
  const run: ReplayRun = { id, state: "running", elapsedSeconds: 0, counts: progressCounts("") };
  const started = Date.now();
  processState.evidenceDeskOfflineReplay = { run, dir, started };

  function fail(error: NonNullable<ReplayRun["error"]>) {
    replayStatus(id);
    run.state = "failed";
    run.error = error;
  }

  try {
    const { child, stop, work } = launchReviewer(config, dir, { receipts: config.receipts });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stop(); }, maxRuntime);
    process.once("exit", stop);
    child.once("error", () => fail("start_failed"));
    child.once("close", (code) => {
      clearTimeout(timer);
      process.removeListener("exit", stop);
      if (run.state !== "running") return;
      if (timedOut || code !== 0) {
        fail(timedOut ? "timed_out" : "replay_failed");
        return;
      }
      replayStatus(id);
      try {
        run.result = verifiedResult(readSmallFile(join(work, "verification.json"), 16 * 1024));
        for (const { id, total } of stages) run.counts[id] = total;
        run.state = "passed";
      } catch {
        fail("verification_failed");
      }
    });
  } catch {
    fail("start_failed");
  }
  return replayStatus(id);
}
