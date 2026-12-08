import { describe, expect, it } from "vitest";

import { startInput, statusInput } from "./contracts";
import { isReviewerOrigin, progressCounts, verifiedResult } from "./runner";

describe("local reviewer boundary", () => {
  const origin = "http://127.0.0.1:3113";
  const req = (headers: HeadersInit, url = origin) => new Request(url, { headers });
  const host = "127.0.0.1:3113";

  it("permits the exact loopback host and requires the browser POST origin", () => {
    expect(isReviewerOrigin(req({ host, origin }), "3113", true)).toBe(true);
    expect(isReviewerOrigin(req({ host }), "3113", true)).toBe(false);
    expect(isReviewerOrigin(req({ host }), "3113", false)).toBe(true);
  });

  it("rejects foreign origin, alternate hostname, or cross-site fetch", () => {
    expect(isReviewerOrigin(req({ host, origin: "https://example.com" }), "3113", false)).toBe(false);
    expect(isReviewerOrigin(req({ host, origin: "null" }), "3113", false)).toBe(false);
    expect(isReviewerOrigin(req({ host: "localhost:3113", origin }), "3113", true)).toBe(false);
    expect(isReviewerOrigin(req({ host }, "http://localhost:3113"), "3113", false)).toBe(true);
    expect(isReviewerOrigin(req({ host, origin, "sec-fetch-site": "cross-site" }), "3113", true)).toBe(false);
  });

  it("does not accept paths, keys, live mode, or arbitrary run IDs", () => {
    expect(startInput.safeParse({}).success).toBe(true);
    expect(startInput.safeParse({ mode: "live" }).success).toBe(false);
    expect(startInput.safeParse({ receipts: "/other" }).success).toBe(false);
    expect(startInput.safeParse({ key: "ignored" }).success).toBe(false);
    expect(statusInput.safeParse({ runId: "../../elsewhere" }).success).toBe(false);
    expect(statusInput.safeParse({ runId: "dc6bfbd8-858a-4830-922b-3240455b5ae5" }).success).toBe(true);
  });
});

describe("reviewer progress and result", () => {
  const stage = { ndcg10: 0.83424, hits: [219, 271, 286] };
  const receipt = {
    mode: "offline_exact_request_judgment_replay", queries: 300, candidates_per_query: 100,
    matched: { full_text: 1899, source_grade: 601, pairwise: 3440 },
    total_matched: 5940, missing: 0, unused: 0, live_calls_this_replay: 0, qrels_read: false,
    altered_request_rejected: true, changed_query_rejected: true, novel_query_rejected: true, submission_result: false,
    ranking_sha256: "0e87dc3c7aba6bbfdb6d1a26b743403c89bbb855d47c9fe9861570ee221e12d8",
    regenerated_test_pools_sha256: "4da669e6b718ee4fb4c3c3ef59b98b6c923dcb3daa75c3c85d55b4f851d56ce9",
    ndcg_at_10: stage.ndcg10, hit1_5_10: stage.hits,
    stage_scores: { retrieval: stage, full_text: stage, source_grade: stage, pairwise: stage },
  };

  it("reports only bounded monotonic counters, tolerating a partial write", () => {
    const raw = [
      '{"stage":"index","done":128}',
      '{"stage":"index","done":63}',
      '{"stage":"index","done":5184}',
      '{"stage":"retrieval","done":0.5}',
      '{"stage":"__proto__","done":10}',
      '{"stage":"retrieval","done":40}',
      '{"stage":"retrieval","done":41}',
    ].join("\n");
    expect(progressCounts(raw)).toEqual({
      index: 128, retrieval: 40, full_text: 0, source_grade: 0, pairwise: 0, score: 0, controls: 0,
    });
  });

  it("only projects the verified summary, not extra receipt fields", () => {
    expect(verifiedResult(JSON.stringify({ ...receipt, internal: "/private/run.log" }))).toEqual({
      score: stage, stageScores: receipt.stage_scores, matchedHashes: 5940, providerCalls: 0, controlsPassed: 2,
    });
  });

  it.each([
    { missing: 1 }, { unused: 1 }, { live_calls_this_replay: 1 }, { changed_query_rejected: false },
    { submission_result: true }, { ranking_sha256: "" }, { ndcg_at_10: 0.8313 },
    { stage_scores: { ...receipt.stage_scores, pairwise: { ...stage, hits: [218, 271, 286] } } },
  ])("fails closed when verification differs: %j", (altered) => {
    expect(() => verifiedResult(JSON.stringify({ ...receipt, ...altered }))).toThrow();
  });
});
