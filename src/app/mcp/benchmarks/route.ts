import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";

import { benchmarkTools, startInput, statusInput, type ReplayStatus } from "@/lib/benchmarks/contracts";
import { liveStatusTool, type LiveStatus } from "@/lib/benchmarks/live-contracts";
import { liveBenchmarkStatus } from "@/lib/benchmarks/live-runner";
import { replayStatus, reviewerConfigAccess, startReplay } from "@/lib/benchmarks/runner";
import { handleMcpGet, handleMcpPost } from "@/lib/mcp/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  const access = reviewerConfigAccess(request);
  return access.allowed
    ? handleMcpGet(request, { allowedOrigins: [access.origin], allowSameOrigin: false })
    : new Response(null, { status: access.status });
}

export async function POST(request: Request) {
  const access = reviewerConfigAccess(request);
  if (!access.allowed) return new Response(null, { status: access.status });
  const { config } = access;
  const { receipts, liveKeyFile } = config;
  const response = await handleMcpPost(request, {
    allowedOrigins: [access.origin],
    allowSameOrigin: false,
    createServer() {
      const server = new Server({ name: "evidence-desk-benchmarks", version: "0.1.0" }, {
        capabilities: { tools: {} },
        instructions: "Start or read the offline replay, or read the local live benchmark status. Only the local page can approve a paid run.",
      });
      server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: [...(receipts ? benchmarkTools : []), ...(liveKeyFile ? [liveStatusTool] : [])],
      }));
      server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
        const args = params.arguments ?? {};
        let result: ReplayStatus | LiveStatus | undefined;
        if (receipts && params.name === "start_scifact_replay" && startInput.safeParse(args).success) {
          result = startReplay({ ...config, receipts });
        } else if (receipts && params.name === "get_scifact_replay") {
          const input = statusInput.safeParse(args);
          if (input.success) result = replayStatus(input.data.runId);
        } else if (liveKeyFile && params.name === liveStatusTool.name && startInput.safeParse(args).success) {
          result = liveBenchmarkStatus(config);
        }
        if (!result) throw new McpError(ErrorCode.InvalidParams, "Invalid benchmark tool or input.");
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
      });
      return server;
    },
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
