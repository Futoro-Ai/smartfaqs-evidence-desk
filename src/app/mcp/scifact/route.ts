import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";

import { handleMcpGet, handleMcpPost } from "@/lib/mcp/http";
import { resultInput, scifactTools, searchInput } from "@/lib/scifact/contracts";
import { hasSciFactCorpus, readSciFactRerank, scifactAccess, searchSciFact } from "@/lib/scifact/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const access = scifactAccess(request);
  return access.allowed ? handleMcpGet(request, { allowedOrigins: [access.origin], allowSameOrigin: false })
    : new Response(null, { status: access.status });
}

export async function POST(request: Request) {
  const access = scifactAccess(request);
  if (!access.allowed) return new Response(null, { status: access.status });
  if (!await hasSciFactCorpus()) return new Response(null, { status: 404 });

  const response = await handleMcpPost(request, {
    allowedOrigins: [access.origin],
    allowSameOrigin: false,
    createServer() {
      const server = new Server({ name: "evidence-desk-scifact", version: "0.1.0" }, {
        capabilities: { tools: {} },
        instructions: "Search only the pinned local SciFact corpus. Cite results by document ID; say if evidence is insufficient. Tools cannot start a paid rerank.",
      });
      server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...scifactTools] }));
      server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
        let result;
        if (params.name === "search_scifact") {
          const input = searchInput.safeParse(params.arguments);
          if (!input.success) throw new McpError(ErrorCode.InvalidParams, "Enter a bounded SciFact query only.");
          result = await searchSciFact(input.data.query).catch(() => null);
        } else if (params.name === "get_scifact_rerank") {
          const input = resultInput.safeParse(params.arguments);
          if (!input.success) throw new McpError(ErrorCode.InvalidParams, "Enter the reviewer-provided result ID only.");
          result = readSciFactRerank(input.data.resultId);
        } else {
          throw new McpError(ErrorCode.InvalidParams, "Unknown SciFact tool.");
        }
        if (!result) return { content: [{ type: "text", text: "SciFact corpus or result is unavailable." }], isError: true };
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
      });
      return server;
    },
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
