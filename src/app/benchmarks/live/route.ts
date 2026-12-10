import { boundedRequest } from "@/lib/mcp/http";
import { liveAction, liveArtifactInput } from "@/lib/benchmarks/live-contracts";
import { cancelLiveBenchmark, liveBenchmarkArtifact, liveBenchmarkStatus, prepareLiveBenchmark, startLiveBenchmark } from "@/lib/benchmarks/live-runner";
import { localReviewerPort, reviewerConfigAccess } from "@/lib/benchmarks/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function GET(request: Request) {
  const access = reviewerConfigAccess(request);
  const params = new URL(request.url).searchParams;
  if (params.size) {
    if (!access.allowed) return reply({ error: "runner_unavailable" }, access.status);
    const input = liveArtifactInput.safeParse(Object.fromEntries(params));
    if (params.size !== 2 || !input.success) return reply({ error: "invalid_input" }, 400);
    const { runId, artifact } = input.data;
    const data = liveBenchmarkArtifact(access.config, runId, artifact);
    if (!data) return reply({ error: "artifact_unavailable" }, 404);
    return new Response(data, { headers: {
      "Cache-Control": "no-store",
      "Content-Type": artifact.endsWith(".jsonl") ? "application/x-ndjson" : "application/json",
      "Content-Disposition": `attachment; filename="${artifact}"`,
      "X-Content-Type-Options": "nosniff",
    } });
  }
  if (access.allowed) return reply(liveBenchmarkStatus(access.config));
  if (access.status === 403) return reply({ error: "forbidden_origin" }, 403);
  return reply(liveBenchmarkStatus(undefined, !localReviewerPort()));
}

export async function POST(request: Request) {
  const access = reviewerConfigAccess(request, true);
  if (!access.allowed) return reply({ error: "runner_unavailable" }, access.status);
  if (request.headers.get("sec-fetch-site") !== "same-origin") return reply({ error: "browser_required" }, 403);
  if (new URL(request.url).search || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return reply({ error: "invalid_input" }, 400);
  }
  const bounded = await boundedRequest(request, 1024).catch(() => null);
  if (!bounded) return reply({ error: "invalid_body" }, 413);
  const input = liveAction.safeParse(await bounded.json().catch(() => null));
  if (!input.success) return reply({ error: "invalid_input" }, 400);
  const { config } = access;
  if (input.data.action === "prepare") {
    const approval = prepareLiveBenchmark(config);
    return approval ? reply(approval) : reply({ error: "approval_unavailable" }, 409);
  }
  const accepted = input.data.action === "start" ? startLiveBenchmark(config, input.data.approvalId)
    : cancelLiveBenchmark(input.data.runId);
  return accepted ? reply(liveBenchmarkStatus(config)) : reply({ error: "review_again" }, 409);
}
