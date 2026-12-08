import { z } from "zod";

export const stages = [
  { id: "index", label: "Build indexes", total: 5183, unit: "documents", detail: "Index the pinned SciFact corpus with BM25F and local BGE embeddings." },
  { id: "retrieval", label: "Retrieve candidates", total: 300, unit: "pools", detail: "Fuse lexical and semantic ranks into 100 candidates per query." },
  { id: "full_text", label: "Full-text relevance", total: 1899, unit: "hashes", detail: "Reuse exact recorded judgments to rank the complete candidate pool." },
  { id: "source_grade", label: "Source-grade selection", total: 601, unit: "hashes", detail: "Apply the recorded evidence-quality judgments to the top 20." },
  { id: "pairwise", label: "Top-ten tournament", total: 3440, unit: "hashes", detail: "Replay both passage orders and verify the final ranking lock." },
  { id: "score", label: "Score with MTEB", total: 1, unit: "evaluation", detail: "Score the locked orders against the pinned public judgments." },
  { id: "controls", label: "Verify receipt rejection", total: 2, unit: "controls", detail: "Confirm a changed query and a novel ID cannot reuse recorded judgments." },
] as const;

export type StageId = (typeof stages)[number]["id"];
export type StageCounts = Record<StageId, number>;
export const scoreSchema = z.object({
  ndcg10: z.number().min(0).max(1),
  hits: z.tuple([z.int().min(0).max(300), z.int().min(0).max(300), z.int().min(0).max(300)]),
});
export const stageScoreSchema = z.object({
  retrieval: scoreSchema, full_text: scoreSchema, source_grade: scoreSchema, pairwise: scoreSchema,
});

export type ReplayRun = {
  id: string;
  state: "running" | "passed" | "failed";
  elapsedSeconds: number;
  counts: StageCounts;
  error?: "start_failed" | "replay_failed" | "verification_failed" | "timed_out";
  result?: {
    score: z.infer<typeof scoreSchema>;
    stageScores: z.infer<typeof stageScoreSchema>;
    matchedHashes: 5940;
    providerCalls: 0;
    controlsPassed: 2;
  };
};

export type ReplayStatus = { available: boolean; run: ReplayRun | null };

export const startInput = z.strictObject({});
export const statusInput = z.strictObject({ runId: z.uuid().optional() });
export const benchmarkTools = [
  {
    name: "start_scifact_replay",
    title: "Start SciFact offline replay",
    description: "Start the fixed no-cost JEV 1.13 receipt replay, or return the run already in progress. No provider calls.",
    inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: false, untrustedContentHint: false },
  },
  {
    name: "get_scifact_replay",
    title: "Get SciFact replay status",
    description: "Read counts, stage progress, and final scores for the latest local replay or its run ID.",
    inputSchema: { type: "object" as const, properties: { runId: { type: "string", format: "uuid" } }, additionalProperties: false },
    annotations: { readOnlyHint: true, untrustedContentHint: false },
  },
] as const;
