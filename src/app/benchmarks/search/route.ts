import { boundedRequest } from "@/lib/mcp/http";
import { browserSearchInput, type SciFactMode } from "@/lib/scifact/contracts";
import { hasSciFactCorpus, readSciFactRerank, rerankSciFact, scifactAccess, searchSciFact } from "@/lib/scifact/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const access = scifactAccess(request);
  if (!access.allowed && access.status === 403) return reply({ error: "forbidden_origin" }, 403);
  const mode: SciFactMode = !access.allowed ? "showcase" : await hasSciFactCorpus() ? "ready" : "corpus_required";
  return reply({ mode });
}

export async function POST(request: Request) {
  const access = scifactAccess(request, true);
  if (!access.allowed) return reply({ error: "search_unavailable" }, access.status);
  if (new URL(request.url).search || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return reply({ error: "invalid_input" }, 400);
  }
  const bounded = await boundedRequest(request, 4096).catch(() => null);
  if (!bounded) return reply({ error: "invalid_body" }, 413);
  const input = browserSearchInput.safeParse(await bounded.json().catch(() => null));
  if (!input.success) return reply({ error: "invalid_input" }, 400);
  if ("resultId" in input.data) {
    const result = readSciFactRerank(input.data.resultId);
    return result ? reply(result) : reply({ error: "result_unavailable" }, 404);
  }
  try {
    if ("rerank" in input.data) {
      if (request.headers.get("sec-fetch-site") !== "same-origin") return reply({ error: "browser_required" }, 403);
      const result = await rerankSciFact(input.data.query);
      return result ? reply(result) : reply({ error: "rerank_busy" }, 409);
    }
    return reply(await searchSciFact(input.data.query));
  } catch {
    return reply({ error: "corpus_unavailable" }, 503);
  }
}
