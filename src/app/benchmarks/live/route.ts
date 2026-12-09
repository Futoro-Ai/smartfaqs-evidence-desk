import { boundedRequest } from "@/lib/mcp/http";
import { liveAction } from "@/lib/benchmarks/live-contracts";
import { cancelLiveBenchmark, liveBenchmarkStatus, prepareLiveBenchmark, startLiveBenchmark } from "@/lib/benchmarks/live-runner";
import { localReviewerPort, reviewerConfigAccess } from "@/lib/benchmarks/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function GET(request: Request) {
  const access = reviewerConfigAccess(request);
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
