import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";

import { benchmarkTools, startInput, statusInput, type ReplayStatus } from "@/lib/benchmarks/contracts";
import { replayStatus, reviewerAccess, startReplay } from "@/lib/benchmarks/runner";
import { handleMcpGet, handleMcpPost } from "@/lib/mcp/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  const access = reviewerAccess(request);
  return access.allowed
    ? handleMcpGet(request, { allowedOrigins: [access.origin], allowSameOrigin: false })
    : new Response(null, { status: access.status });
}

export function POST(request: Request) {
  const access = reviewerAccess(request);
  if (!access.allowed) return new Response(null, { status: access.status });
  return handleMcpPost(request, {
    allowedOrigins: [access.origin],
    allowSameOrigin: false,
    createServer() {
      const server = new Server({ name: "evidence-desk-benchmarks", version: "0.1.0" }, {
        capabilities: { tools: {} },
        instructions: "Only the pinned local SciFact replay is available. Poll for individual stage counts; no provider or submission tools exist.",
      });
      server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...benchmarkTools] }));
      server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
        const args = params.arguments ?? {};
        let result: ReplayStatus | undefined;
        if (params.name === "start_scifact_replay" && startInput.safeParse(args).success) {
          result = startReplay(access.config);
        } else if (params.name === "get_scifact_replay") {
          const input = statusInput.safeParse(args);
          if (input.success) result = replayStatus(input.data.runId);
        }
        if (!result) throw new McpError(ErrorCode.InvalidParams, "Invalid benchmark tool or input.");
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
      });
      return server;
    },
  });
}
