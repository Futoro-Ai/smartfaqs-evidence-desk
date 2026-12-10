import { randomUUID } from "node:crypto";
import { accessSync, constants, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { readLiveKeyFile } from "../../../benchmarks/mteb_rehearsal/scifact_live_key.mjs";
import limits from "../../../benchmarks/mteb_rehearsal/scifact-live-limits.json";
import recipe from "../../../benchmarks/reviewer/runtime-lock.json";
import { scoreSchema, stageScoreSchema } from "./contracts";
import { livePlan, liveStages, mtebArtifactNames, type LiveProgress, type LiveRun, type LiveStatus, type LiveUsage, type MtebArtifactName } from "./live-contracts";
import { launchReviewer, readSmallFile, type ReviewerConfig } from "./runner";

const approvalLifetimeMs = 5 * 60_000;
// Allow the worker's 10-second requests to settle before the 30-minute process deadline.
const runtimeMs = 29 * 60_000;
const settleMs = 20_000;
const maxRequests = 100_000;
const count = z.int().min(0).max(maxRequests);
const hits = z.int().min(0).max(livePlan.queries);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const executionSchema = z.object({
  mode: z.literal("live"), status: z.enum(["COMPLETE", "INCOMPLETE"]), stop: z.string().nullable(),
  model: z.literal(livePlan.model), qrels_read: z.literal(false), max_requests_per_second: z.literal(livePlan.maxRequestsPerSecond),
  retries: z.literal(livePlan.retries), cap_usd: z.literal(livePlan.budgetUsd),
  requests: count, settled: count, unknown_usage: count, input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(), ranking_sha256: digest.optional(),
  fallbacks: z.object({ full: hits, source: hits, pairwise: hits }).optional(),
});
const resultSchema = z.object({
  mode: z.literal("fresh_live_benchmark"), model: z.literal(livePlan.model),
  queries: z.literal(livePlan.queries), corpus_documents: z.literal(livePlan.corpusDocuments),
  provider_calls: count, mock_calls: z.literal(0), submission_result: z.literal(false),
  ranking_sha256: digest, score: scoreSchema, stage_scores: stageScoreSchema,
});
type Approval = { id: string; expiresAt: number; config: string; keyIdentity: string };
type Job = { run: LiveRun; dir: string; started: number; stopReason?: "cancelled" | "timed_out" };
type Session = { approval?: Approval; job?: Job };
// ponytail: one paid job per loopback server. Keep state process-wide across Next route bundles.
const localProcess = globalThis as typeof globalThis & { evidenceDeskLiveBenchmark?: Session };
const session = localProcess.evidenceDeskLiveBenchmark ??= {};

function active(job: Job | undefined = session.job) {
  return job?.run.state === "running" || job?.run.state === "stopping";
}

function checkSetup(config: ReviewerConfig | undefined) {
  if (!config?.liveKeyFile) return { availability: "setup_required" } as const;
  try {
    // These files belong to the local reviewer, not the hosted deployment.
    for (const name of ["corpus.jsonl", "queries.jsonl", "qrels/test.tsv"]) {
      const datasetFile = join(/* turbopackIgnore: true */ config.dataset, name);
      if (!statSync(/* turbopackIgnore: true */ datasetFile).isFile()) return { availability: "setup_required" } as const;
    }
    if (!statSync(config.model).isDirectory()) return { availability: "setup_required" } as const;
    accessSync(config.mtebPython, constants.X_OK);
    accessSync(config.bgePython, constants.X_OK);
  } catch {
    return { availability: "setup_required" } as const;
  }
  try {
    return { availability: "ready", keyIdentity: readLiveKeyFile(config.liveKeyFile).identity } as const;
  } catch {
    return { availability: "key_unavailable" } as const;
  }
}

export function liveProgress(raw: string): LiveProgress {
  const progress = Object.fromEntries(liveStages.map(({ id, total }) => [id, { done: 0, total }])) as LiveProgress;
  for (const line of raw.split("\n").slice(0, -1)) {
    try {
      const { stage, done, total } = JSON.parse(line);
      const spec = liveStages.find(({ id }) => id === stage);
      if (!spec) continue;
      const size = spec.total ?? total;
      const previous = progress[spec.id];
      if (Number.isSafeInteger(size) && size > 0 && size <= maxRequests &&
          (previous.total === null || previous.total === size) &&
          Number.isSafeInteger(done) && done >= previous.done && done <= size) {
        progress[spec.id] = { done, total: size };
      }
    } catch {
      // A progress record is not a result receipt.
    }
  }
  return progress;
}

function refreshProgress(job: Job) {
  job.run.elapsedSeconds = Math.floor((Date.now() - job.started) / 1000);
  try {
    job.run.progress = liveProgress(readSmallFile(join(job.dir, "progress.jsonl"), 128 * 1024));
  } catch {
    // The child may not have written a stage count yet.
  }
}

export function liveBenchmarkStatus(config: ReviewerConfig | undefined, showcase = false): LiveStatus {
  if (showcase) return { availability: "showcase", plan: livePlan, run: null };
  const job = session.job;
  if (job && active(job)) refreshProgress(job);
  return { availability: checkSetup(config).availability, plan: livePlan, run: job?.run ?? null };
}

export function prepareLiveBenchmark(config: ReviewerConfig) {
  if (active()) return null;
  const setup = checkSetup(config);
  if (setup.availability !== "ready") return null;
  const approval = { id: randomUUID(), expiresAt: Date.now() + approvalLifetimeMs,
    config: JSON.stringify(config), keyIdentity: setup.keyIdentity };
  session.approval = approval;
  return { approvalId: approval.id, expiresAt: approval.expiresAt, plan: livePlan };
}

function stopDispatch(job: Job, reason: "cancelled" | "timed_out") {
  if (job.stopReason) return;
  writeFileSync(join(job.dir, "cancel"), "", { flag: "wx", mode: 0o600 });
  job.stopReason = reason;
  job.run.state = "stopping";
}

export function cancelLiveBenchmark(runId: string) {
  const job = session.job;
  if (!job || job.run.id !== runId || !active(job)) return false;
  try {
    stopDispatch(job, "cancelled");
    return true;
  } catch {
    return false;
  }
}

function artifactPath(work: string, name: MtebArtifactName) {
  return join(work, "mteb-cache", "results", recipe.mteb_model_name.replace("/", "__"),
    recipe.recipe_revision, name);
}

function readArtifact(work: string, name: MtebArtifactName) {
  const path = artifactPath(work, name);
  if (realpathSync(path) !== path) throw new Error("invalid_local_artifact");
  const data = readSmallFile(path, 1024 * 1024);
  if (!data.trim()) throw new Error("invalid_local_artifact");
  return data;
}

export function liveBenchmarkArtifact(config: ReviewerConfig, runId: string, name: MtebArtifactName) {
  const job = session.job;
  if (job?.run.state !== "completed" || job.run.id !== runId || job.dir !== join(config.output, runId)) return;
  try {
    return readArtifact(join(job.dir, "live"), name);
  } catch {
    return;
  }
}

function collectResult(job: Job, work: string, code: number | null) {
  refreshProgress(job);
  job.run.state = job.stopReason === "cancelled" ? "cancelled" : "failed";
  if (job.stopReason === "timed_out") job.run.error = "timed_out";
  else if (!job.stopReason) job.run.error = code === 0 ? "verification_failed" : "benchmark_failed";
  try {
    const receipt = executionSchema.parse(JSON.parse(readSmallFile(join(work, "search-1/ranked/execution.json"), 16 * 1024)));
    if (receipt.settled > receipt.requests || receipt.unknown_usage > receipt.settled) return;
    const usage: LiveUsage = { requests: receipt.requests, settled: receipt.settled,
      unknownUsage: receipt.unknown_usage, inputTokens: receipt.input_tokens, outputTokens: receipt.output_tokens,
      meteredCostUsd: receipt.input_tokens * (limits.referenceInputPricePerMillionUsd / 1e6), fallbacks: receipt.fallbacks };
    job.run.usage = usage;
    if (job.stopReason) return;
    if (receipt.stop === "budget_cap") job.run.error = "budget_cap";
    if (code !== 0 || receipt.status !== "COMPLETE" || receipt.stop !== null ||
        !receipt.requests || receipt.settled !== receipt.requests || receipt.unknown_usage ||
        !receipt.ranking_sha256 || !receipt.fallbacks || usage.meteredCostUsd > livePlan.budgetUsd) return;
    const result = resultSchema.parse(JSON.parse(readSmallFile(join(work, "fresh-summary.json"), 16 * 1024)));
    if (result.ranking_sha256 !== receipt.ranking_sha256 || result.provider_calls !== receipt.requests ||
        result.score.ndcg10 !== result.stage_scores.pairwise.ndcg10 ||
        result.score.hits.some((value, i) => value !== result.stage_scores.pairwise.hits[i])) return;
    for (const name of mtebArtifactNames) readArtifact(work, name);
    job.run.result = { score: result.score, stageScores: result.stage_scores, rankingSha256: result.ranking_sha256 };
    job.run.state = "completed";
    delete job.run.error;
  } catch {
    // An incomplete or malformed run has no score. Partial evidence stays in the local folder.
  }
}

export function startLiveBenchmark(config: ReviewerConfig, approvalId: string) {
  const approval = session.approval;
  if (active() || !approval || approval.id !== approvalId) return false;
  delete session.approval;
  if (!config.liveKeyFile || approval.expiresAt <= Date.now() || approval.config !== JSON.stringify(config)) return false;
  const setup = checkSetup(config);
  if (setup.availability !== "ready" || setup.keyIdentity !== approval.keyIdentity) return false;

  const id = randomUUID();
  const job: Job = { run: { id, state: "running", elapsedSeconds: 0, progress: liveProgress("") },
    dir: join(config.output, id), started: Date.now() };
  session.job = job;
  try {
    const { child, stop, work } = launchReviewer(config, job.dir, {
      liveKeyFile: config.liveKeyFile, approvedKeyIdentity: approval.keyIdentity,
    });
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      try {
        stopDispatch(job, "timed_out");
      } catch {
        job.stopReason ??= "timed_out";
      }
      watchdog = setTimeout(stop, settleMs);
    }, runtimeMs);
    process.once("exit", stop);
    child.once("error", () => { job.run.state = "failed"; job.run.error = "start_failed"; });
    child.once("close", (code) => {
      clearTimeout(timer);
      clearTimeout(watchdog);
      process.removeListener("exit", stop);
      if (job.run.error !== "start_failed") collectResult(job, work, code);
    });
  } catch {
    job.run.state = "failed";
    job.run.error = "start_failed";
  }
  return true;
}
