import { z } from "zod";
import limits from "../../../benchmarks/mteb_rehearsal/scifact-live-limits.json";
import { type StageId, scoreSchema, stageScoreSchema } from "./contracts";
import { sciFactFresh } from "./reference";

const estimatedInputTokens = 55_000_000;
export const livePlan = {
  model: limits.model,
  queries: 300,
  corpusDocuments: 5183,
  budgetUsd: limits.meteredBudgetUsd,
  referenceInputPricePerMillionUsd: limits.referenceInputPricePerMillionUsd,
  estimatedInputTokens,
  estimatedCostUsd: (estimatedInputTokens / 1e6) * limits.referenceInputPricePerMillionUsd,
  maxRequestsPerSecond: limits.maxRequestsPerSecond,
  retries: limits.retries,
  referenceRequests: sciFactFresh.requests,
} as const;

type LiveStage = Exclude<StageId, "controls">;
export const liveStages = [
  { id: "index", label: "Build indexes", unit: "documents", total: livePlan.corpusDocuments, detail: "Build BM25F and local BGE indexes." },
  { id: "retrieval", label: "Retrieve candidates", unit: "pools", total: livePlan.queries, detail: "Fuse lexical and semantic results for each query." },
  { id: "full_text", label: "Full-text relevance", unit: "requests", total: null, detail: "Ask JEV to score each query's 100 candidates." },
  { id: "source_grade", label: "Source-grade selection", unit: "requests", total: null, detail: "Assess the top 20 sources with fresh judgments." },
  { id: "pairwise", label: "Top-ten tournament", unit: "requests", total: null, detail: "Compare passages in both orientations and lock the rankings." },
  { id: "score", label: "Score with MTEB", unit: "evaluation", total: 1, detail: "Score the locked rankings against the pinned relevance labels." },
] as const satisfies ReadonlyArray<{ id: LiveStage; label: string; unit: string; total: number | null; detail: string }>;
export type LiveProgress = Record<LiveStage, { done: number; total: number | null }>;
export type LiveUsage = {
  requests: number;
  settled: number;
  unknownUsage: number;
  inputTokens: number;
  outputTokens: number;
  meteredCostUsd: number;
  fallbacks?: { full: number; source: number; pairwise: number };
};
export type LiveRun = {
  id: string;
  state: "running" | "stopping" | "completed" | "cancelled" | "failed";
  elapsedSeconds: number;
  progress: LiveProgress;
  error?: "start_failed" | "benchmark_failed" | "verification_failed" | "timed_out" | "budget_cap";
  usage?: LiveUsage;
  result?: { score: z.infer<typeof scoreSchema>; stageScores: z.infer<typeof stageScoreSchema>; rankingSha256: string };
};
export type LiveStatus = {
  availability: "showcase" | "setup_required" | "key_unavailable" | "ready";
  plan: typeof livePlan;
  run: LiveRun | null;
};
export type LiveApproval = { approvalId: string; expiresAt: number; plan: typeof livePlan };
export const liveAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("prepare") }),
  z.strictObject({ action: z.literal("start"), approvalId: z.uuid(), approved: z.literal(true) }),
  z.strictObject({ action: z.literal("cancel"), runId: z.uuid() }),
]);
export const mtebArtifactNames = ["SciFact.json", "model_meta.json", "run_settings.jsonl"] as const;
export type MtebArtifactName = (typeof mtebArtifactNames)[number];
export const liveArtifactInput = z.strictObject({ runId: z.uuid(), artifact: z.enum(mtebArtifactNames) });
export const liveStatusTool = {
  name: "get_scifact_live_benchmark",
  title: "Read full SciFact benchmark status",
  description: "Read the local plan, stage progress, and results. Only the human reviewer in the local page can approve a paid run.",
  inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, untrustedContentHint: false },
};
