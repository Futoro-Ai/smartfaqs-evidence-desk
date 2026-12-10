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

// Public aggregates from the fresh uniform-batching run and its offline rescore.
const uniformTournament = { label: "Top-ten tournament", ndcg10: 0.83768, hits: [221, 270, 287] } as const;

export const sciFactFresh = {
  queries: 300,
  hit100: 294,
  requests: 5882,
  elapsed: "21 min 32 sec",
  meteredUsd: 2.20,
  score: uniformTournament,
  stages: [
    { label: "Hybrid retrieval", ndcg10: 0.70417, hits: [176, 238, 252] },
    { label: "Full-text relevance", ndcg10: 0.81654, hits: [212, 265, 285] },
    { label: "Source-grade selection", ndcg10: 0.82251, hits: [214, 265, 287] },
    uniformTournament,
  ],
} as const;

export const repositoryUrl = "https://github.com/Futoro-Ai/smartfaqs-evidence-desk";
const reviewerRevision = "95d75909227e601f708e569ef3c65f175ece3b05";
const reviewerSourceUrl = repositoryUrl + "/blob/" + reviewerRevision;
const reviewerAssetsUrl = repositoryUrl + "/releases/download/scifact-review-v1";

export const reviewerGuideUrl = repositoryUrl + "/blob/main/docs/BENCHMARKS.md#set-up-the-local-reviewer";
export const benchmarkDisclosureUrl = reviewerSourceUrl + "/benchmarks/mteb_rehearsal/submission/README.md#prior-inspection-and-limits";
export const reviewerPackage = {
  archive: reviewerAssetsUrl + "/evidence-desk-scifact-review-v1.zip",
  links: [
    { label: "MTEB result (SciFact.json)", href: reviewerAssetsUrl + "/SciFact.json" },
    { label: "Offline verification report", href: reviewerAssetsUrl + "/verification.json" },
    { label: "SHA-256 checksums", href: reviewerAssetsUrl + "/SHA256SUMS" },
    { label: "Pinned SearchProtocol source", href: reviewerSourceUrl + "/benchmarks/mteb_rehearsal/scifact_search_protocol.py" },
  ],
} as const;

export function formatNdcg10(score: number): string {
  return (100 * score).toFixed(2);
}
