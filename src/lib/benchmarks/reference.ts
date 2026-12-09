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

export const repositoryUrl = "https://github.com/Futoro-Ai/smartfaqs-evidence-desk";
const reviewerRevision = "95d75909227e601f708e569ef3c65f175ece3b05";
const reviewerSourceUrl = repositoryUrl + "/blob/" + reviewerRevision;
const reviewerAssetsUrl = repositoryUrl + "/releases/download/scifact-review-v1";

export const reviewerGuideUrl = reviewerSourceUrl + "/docs/BENCHMARKS.md#run-the-8342-replay-in-evidence-desk";
export const reviewerPackage = {
  archive: reviewerAssetsUrl + "/evidence-desk-scifact-review-v1.zip",
  links: [
    { label: "MTEB result (SciFact.json)", href: reviewerAssetsUrl + "/SciFact.json" },
    { label: "Offline verification report", href: reviewerAssetsUrl + "/verification.json" },
    { label: "SHA-256 checksums", href: reviewerAssetsUrl + "/SHA256SUMS" },
    { label: "Pinned SearchProtocol source", href: reviewerSourceUrl + "/benchmarks/mteb_rehearsal/scifact_search_protocol.py" },
    { label: "Benchmark disclosure", href: reviewerSourceUrl + "/benchmarks/mteb_rehearsal/submission/README.md#prior-inspection-and-limits" },
  ],
} as const;

export function formatNdcg10(score: number): string {
  return (100 * score).toFixed(2);
}
