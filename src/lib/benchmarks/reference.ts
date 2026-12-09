// Public aggregates from the exact-hash SciFact replay verified for PR #10.
const tournament = { label: "Top-ten tournament", ndcg10: 0.83424, hits: [219, 271, 286] } as const;

export const sciFactReference = {
  queries: 300,
  matchedHashes: 5940,
  providerCalls: 0,
  score: tournament,
  stages: [
    { label: "Hybrid retrieval", ndcg10: 0.70417, hits: [176, 238, 252] },
    { label: "Full-text relevance", ndcg10: 0.80621, hits: [207, 265, 282] },
    { label: "Source-grade selection", ndcg10: 0.81650, hits: [209, 266, 286] },
    tournament,
  ],
} as const;

export const reviewerGuideUrl =
  "https://github.com/Futoro-Ai/smartfaqs-evidence-desk/blob/main/docs/BENCHMARKS.md#run-the-8342-replay-in-evidence-desk";

export function formatNdcg10(score: number): string {
  return (100 * score).toFixed(2);
}
