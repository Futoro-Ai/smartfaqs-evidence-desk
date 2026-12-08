import { statusInput } from "@/lib/benchmarks/contracts";
import { replayStatus, reviewerAccess, startReplay } from "@/lib/benchmarks/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function GET(request: Request) {
  const access = reviewerAccess(request);
  if (!access.allowed) {
    return access.status === 404
      ? reply({ available: false, run: null })
      : reply({ error: "forbidden_origin" }, 403);
  }
  const query = new URL(request.url).searchParams;
  const input = statusInput.safeParse(Object.fromEntries(query));
  if (!input.success || query.size > 1) return reply({ error: "invalid_input" }, 400);
  return reply(replayStatus(input.data.runId));
}

export function POST(request: Request) {
  const access = reviewerAccess(request, true);
  if (!access.allowed) return reply({ error: "runner_unavailable" }, access.status);
  // Next exposes a stream even for an empty HTTP POST.
  if ((request.headers.get("content-length") ?? "0") !== "0" ||
      request.headers.has("transfer-encoding") || new URL(request.url).search) {
    return reply({ error: "invalid_input" }, 400);
  }
  return reply(startReplay(access.config));
}
