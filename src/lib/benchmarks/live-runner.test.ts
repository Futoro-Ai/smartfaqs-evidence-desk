import { EventEmitter } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn }));

const host = "127.0.0.1:3113";
const origin = "http://" + host;
const url = origin + "/benchmarks/live";
const headers = { host, origin, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const fakeKey = "never_a_real_JEV_key";
const fakeId = "dc6bfbd8-858a-4830-922b-3240455b5ae5";
const rankingHash = "f".repeat(64);
const score = { ndcg10: 0.31, hits: [20, 55, 90] };
const receipt = {
  status: "COMPLETE", mode: "live", stop: null, model: "jev-1.13.0", qrels_read: false,
  max_requests_per_second: 7, retries: 0, cap_usd: 5.00, requests: 6000, settled: 6000, unknown_usage: 0,
  input_tokens: 1_000_000, output_tokens: 1234, ranking_sha256: rankingHash, fallbacks: { full: 0, source: 0, pairwise: 4 },
};
const summary = {
  mode: "fresh_live_benchmark", model: "jev-1.13.0", queries: 300, corpus_documents: 5183,
  provider_calls: 6000, mock_calls: 0, submission_result: false, ranking_sha256: rankingHash, score,
  stage_scores: { retrieval: score, full_text: score, source_grade: score, pairwise: score },
};

let dir: string, configPath: string, keyFile: string, child: EventEmitter;
let api: typeof import("@/app/benchmarks/live/route");
let mcp: typeof import("@/app/mcp/benchmarks/route");

async function post(body: object, overrides?: Record<string, string>): Promise<Response> {
  return api.POST(new Request(url, { method: "POST", headers: { ...headers, ...overrides }, body: JSON.stringify(body) }));
}

function get(query = "", overrides?: Record<string, string>) {
  return api.GET(new Request(url + query, { headers: { host, ...overrides } }));
}

async function approval() {
  const response = await post({ action: "prepare" });
  expect(response.status).toBe(200);
  return (await response.json()).approvalId as string;
}

function begin(approvalId: string) {
  return post({ action: "start", approvalId, approved: true });
}

function saveResult(execution: object, result: object, withArtifacts = true) {
  const work = spawn.mock.calls[0][1][4] as string;
  mkdirSync(join(work, "search-1/ranked"), { recursive: true });
  writeFileSync(join(work, "search-1/ranked/execution.json"), JSON.stringify(execution));
  writeFileSync(join(work, "fresh-summary.json"), JSON.stringify(result));
  if (withArtifacts) {
    const native = join(work, "mteb-cache/results/EvidenceDesk__scifact-search-live/jev113-uniform-v2");
    mkdirSync(native, { recursive: true });
    for (const name of ["SciFact.json", "model_meta.json", "run_settings.jsonl"]) {
      writeFileSync(join(native, name), '{"fixture":true}\n');
    }
  }
}

beforeEach(async () => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, "evidenceDeskLiveBenchmark");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("VERCEL_ENV", undefined);
  dir = realpathSync(mkdtempSync(join(tmpdir(), "live-review-")));
  const dataset = join(dir, "data");
  mkdirSync(join(dataset, "qrels"), { recursive: true });
  for (const name of ["corpus.jsonl", "queries.jsonl", "qrels/test.tsv"]) writeFileSync(join(dataset, name), "");
  const python = join(dir, "mock-python");
  writeFileSync(python, "", { mode: 0o700 });
  keyFile = join(dir, "reviewer.env");
  configPath = join(dir, "reviewer.json");
  writeFileSync(keyFile, "TYPESAFE_API_KEY=" + fakeKey + "\n", { mode: 0o600 });
  writeFileSync(configPath, JSON.stringify({
    dataset, model: dir, mtebPython: python, bgePython: python, output: dir, liveKeyFile: keyFile,
  }));
  vi.stubEnv("EVIDENCE_DESK_REVIEW_PORT", "3113");
  vi.stubEnv("EVIDENCE_DESK_REVIEW_CONFIG", configPath);
  child = new EventEmitter();
  spawn.mockReset().mockReturnValue(child);
  api = await import("@/app/benchmarks/live/route");
  mcp = await import("@/app/mcp/benchmarks/route");
});

afterEach(() => {
  child.emit("close", 1);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("live benchmark approval", () => {
  it.each(["VERCEL", "VERCEL_ENV"])("keeps hosted deployments inert even with a private key: %s", async (env) => {
    vi.stubEnv(env, env === "VERCEL" ? "1" : "preview");
    const response = get();
    expect(await response.json()).toMatchObject({ availability: "showcase", run: null,
      plan: { budgetUsd: 5, estimatedInputTokens: 55_000_000, estimatedCostUsd: 2.31 } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await post({ action: "prepare" })).status).toBe(404);
    expect((await begin(fakeId)).status).toBe(404);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("requires launcher configuration, an owner-only key file, and a key value", async () => {
    vi.stubEnv("EVIDENCE_DESK_REVIEW_CONFIG", undefined);
    expect(await get().json()).toMatchObject({ availability: "setup_required" });
    vi.stubEnv("EVIDENCE_DESK_REVIEW_CONFIG", configPath);
    chmodSync(keyFile, 0o644);
    expect(await get().json()).toMatchObject({ availability: "key_unavailable" });
    expect((await post({ action: "prepare" })).status).toBe(409);
    chmodSync(keyFile, 0o600);
    writeFileSync(keyFile, "TYPESAFE_API_KEY=\n");
    expect(await get().json()).toMatchObject({ availability: "key_unavailable" });
    expect((await post({ action: "prepare" })).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("rejects non-browser and cross-origin mutations, and does not accept request-selected transport or keys", async () => {
    expect((await post({ action: "prepare" }, { origin: "https://elsewhere.invalid" })).status).toBe(403);
    expect((await post({ action: "prepare" }, { "sec-fetch-site": "none" })).status).toBe(403);
    expect((await post({ action: "prepare" }, { host: "localhost:3113" })).status).toBe(403);
    expect((await post({ action: "prepare", key: fakeKey })).status).toBe(400);
    expect((await post({ action: "prepare", mode: "mock" })).status).toBe(400);
    expect((await post({ action: "start", approvalId: fakeId, approved: false })).status).toBe(400);
    expect((await begin(fakeId)).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("does not start after approval expires or the key/config changes", async () => {
    const approved = await approval();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301_000);
    expect((await begin(approved)).status).toBe(409);
    now.mockRestore();
    const beforeChange = await approval();
    writeFileSync(keyFile, "TYPESAFE_API_KEY=another_fake_test_key\n");
    expect((await begin(beforeChange)).status).toBe(409);
    const beforeConfigChange = await approval();
    const config = { dataset: join(dir, "data"), model: dir, mtebPython: join(dir, "mock-python"),
      bgePython: join(dir, "mock-python"), output: dir, liveKeyFile: keyFile, receipts: join(dir, "new-receipts") };
    writeFileSync(configPath, JSON.stringify(config));
    expect((await begin(beforeConfigChange)).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("starts only once after consent and uses only the configured private key file", async () => {
    const id = await approval();
    expect(spawn).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([begin(id), begin(id)]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(spawn).toHaveBeenCalledOnce();
    const args = spawn.mock.calls[0][1];
    expect(args.slice(0, 3)).toEqual(["-BP", "-m", "evidence_desk_scifact"]);
    expect(args.slice(-2)).toEqual(["--approve-cap-usd", "5.00"]);
    const snapshot = readFileSync(args[3], "utf8");
    expect(JSON.parse(snapshot).liveKeyFile).toBe(keyFile);
    expect(snapshot).not.toContain(fakeKey);
    expect(spawn.mock.calls[0][2].env.TYPESAFE_API_KEY).toBeUndefined();
    expect(JSON.stringify(spawn.mock.calls[0])).not.toContain(fakeKey);
    expect((await post({ action: "prepare" })).status).toBe(409);
    child.emit("close", 1);
    expect((await begin(id)).status).toBe(409);
  });

  it("exposes live status but no live approval or start tool over MCP", async () => {
    async function rpc(method: string, params?: object) {
      const response = await mcp.POST(new Request(origin + "/mcp/benchmarks", {
        method: "POST", headers: { host, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }));
      return response.json();
    }
    const listed = await rpc("tools/list");
    expect(listed.result.tools.map(({ name }: { name: string }) => name)).toEqual(["get_scifact_live_benchmark"]);
    const status = await rpc("tools/call", { name: "get_scifact_live_benchmark", arguments: {} });
    expect(status.result.structuredContent).toMatchObject({ availability: "ready", run: null });
    expect(JSON.stringify(status)).not.toContain(keyFile);
    expect(JSON.stringify(status)).not.toContain(fakeKey);
    const rejected = await rpc("tools/call", { name: "start_scifact_live_benchmark", arguments: {} });
    expect(rejected.error.code).toBe(-32602);
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe("live benchmark evidence and stop handling", () => {
  it("reports dynamic request totals without using the historical hash counts", async () => {
    const { liveProgress } = await import("./live-runner");
    const raw = [
      '{"stage":"retrieval","done":300}',
      '{"stage":"source_grade","done":0,"total":608}',
      '{"stage":"source_grade","done":201,"total":608}',
      '{"stage":"source_grade","done":701,"total":608}',
      '{"stage":"source_grade","done":400,"total":603}',
      '{"stage":"source_grade","done":200,"total":608}',
      '{"stage":"source_grade","done":230,"total":608}',
    ].join("\n");
    expect(liveProgress(raw).retrieval).toEqual({ done: 300, total: 300 });
    expect(liveProgress(raw).source_grade).toEqual({ done: 201, total: 608 });
    expect(liveProgress(raw).pairwise).toEqual({ done: 0, total: null });
  });

  it("reports a fresh score only when its complete live receipts agree", async () => {
    await begin(await approval());
    saveResult(receipt, summary);
    child.emit("close", 0);
    const result = await get().json();
    expect(result.run).toMatchObject({ state: "completed", result: { score, rankingSha256: rankingHash },
      usage: { requests: 6000, inputTokens: 1_000_000, meteredCostUsd: 0.042, unknownUsage: 0 } });
    expect(JSON.stringify(result)).not.toContain(keyFile);
    expect(JSON.stringify(result)).not.toContain(fakeKey);
  });

  it("serves only named native files from a verified local run", async () => {
    const { run } = await (await begin(await approval())).json();
    const query = "?runId=" + run.id + "&artifact=";
    expect(get(query + "SciFact.json").status).toBe(404);
    saveResult(receipt, summary);
    child.emit("close", 0);
    for (const name of ["SciFact.json", "model_meta.json", "run_settings.jsonl"]) {
      const download = get(query + name);
      expect(download.status).toBe(200);
      expect(download.headers.get("content-disposition")).toBe(`attachment; filename="${name}"`);
      expect(await download.text()).toBe('{"fixture":true}\n');
    }
    expect(get(query + "runner.log").status).toBe(400);
    expect(get(query + "SciFact.json&artifact=SciFact.json").status).toBe(400);
    expect(get(query + "SciFact.json", { origin: "https://elsewhere.invalid" }).status).toBe(403);
    expect(get("?runId=" + fakeId + "&artifact=SciFact.json").status).toBe(404);
    vi.stubEnv("VERCEL", "1");
    expect(get(query + "SciFact.json").status).toBe(404);
  });

  it("withholds the result if the native MTEB files are missing", async () => {
    await begin(await approval());
    saveResult(receipt, summary, false);
    child.emit("close", 0);
    expect(await get().json()).toMatchObject({ run: { state: "failed", error: "verification_failed" } });
  });

  it.each([
    [{ mode: "fake" }, {}],
    [{ unknown_usage: 1 }, {}],
    [{ requests: 8000 }, {}],
    [{ input_tokens: 120_000_000 }, {}],
    [{}, { ranking_sha256: "e".repeat(64) }],
    [{}, { provider_calls: 6001 }],
    [{}, { mock_calls: 5967 }],
  ])("withholds a score if receipt or billing evidence is incomplete or inconsistent: %j %j", async (changes, outcome) => {
    await begin(await approval());
    saveResult({ ...receipt, ...changes }, { ...summary, ...outcome });
    child.emit("close", 0);
    const result = await get().json();
    expect(result.run.state).toBe("failed");
    expect(result.run.result).toBeUndefined();
  });

  it("records a budget stop and preserves metered usage without a score", async () => {
    await begin(await approval());
    saveResult({ ...receipt, status: "INCOMPLETE", stop: "budget_cap" }, summary);
    child.emit("close", 2);
    expect(await get().json()).toMatchObject({ run: { state: "failed", error: "budget_cap", usage: { requests: 6000 } } });
    expect((await get().json()).run.result).toBeUndefined();
  });

  it("requests a graceful cancel and withholds a completed score even if the worker finishes", async () => {
    const started = await (await begin(await approval())).json();
    const runId = started.run.id;
    expect((await post({ action: "cancel", runId: fakeId })).status).toBe(409);
    expect((await post({ action: "cancel", runId })).status).toBe(200);
    expect(existsSync(join(dir, runId, "cancel"))).toBe(true);
    expect(await get().json()).toMatchObject({ run: { state: "stopping" } });
    expect((await post({ action: "prepare" })).status).toBe(409);
    saveResult(receipt, summary);
    child.emit("close", 0);
    const result = await get().json();
    expect(result.run).toMatchObject({ state: "cancelled", usage: { requests: 6000 } });
    expect(result.run.result).toBeUndefined();
  });
});
