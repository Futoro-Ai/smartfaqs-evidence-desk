import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { records, file, stat, open, fetch } = vi.hoisted(() => {
  const records = Array.from({ length: 12 }, (_, i) => JSON.stringify({
    _id: String(100 + i), title: i === 0 ? "Cognition and physical exercise" : "Exercise study " + i,
    text: "The study measured cognition after exercise. ".repeat(60),
  })).join("\n") + "\n";
  const file = { stat: vi.fn(), readFile: vi.fn(), close: vi.fn() };
  return { records, file, stat: vi.fn(), open: vi.fn(), fetch: vi.fn<typeof globalThis.fetch>() };
});
vi.mock("node:fs/promises", async (original) => ({ ...await original<object>(), stat, open }));
vi.mock("../../../benchmarks/mteb_rehearsal/scifact300/recipe.json", async (original) => {
  const { createHash } = await import("node:crypto");
  const { default: recipe } = await original<{ default: Record<string, unknown> }>();
  return { default: { ...recipe, dataset: {
    corpus_documents: 12, file_sha256: { "corpus.jsonl": createHash("sha256").update(records).digest("hex") },
  } } };
});

const host = "127.0.0.1:3113";
const origin = "http://" + host;
const key = "sentinel_not_a_real_typesafe_key";
const query = "exercise and cognition";
const path = origin + "/benchmarks/search";
const headers = { host, origin, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const request = (body: object, overrides?: HeadersInit) =>
  new Request(path, { method: "POST", headers: { ...headers, ...overrides }, body: JSON.stringify(body) });

let pageApi: typeof import("@/app/benchmarks/search/route");
let mcpApi: typeof import("@/app/mcp/scifact/route");
let keyDirectory: string;
let keyFile: string;

function callMcp(method: string, params?: object) {
  return mcpApi.POST(new Request(origin + "/mcp/scifact", {
    method: "POST", headers: { host, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
}

function mockJudgments(init?: RequestInit) {
  const payload = JSON.parse(String(init?.body));
  return Response.json({
    model: "jev-1.13.0", usage: { input_tokens: 123, output_tokens: 4 },
    answers: Object.fromEntries(Object.keys(payload.questions).map((id, index) => [
      id, { type: "noul", noul: index / 10 },
    ])),
  });
}

beforeEach(async () => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, "evidenceDeskSciFact");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("EVIDENCE_DESK_REVIEW_PORT", "3113");
  keyDirectory = mkdtempSync(join(tmpdir(), "scifact-key-test-"));
  keyFile = join(keyDirectory, ".env.local");
  writeFileSync(keyFile, "TYPESAFE_API_KEY=" + key + "\n", { mode: 0o600 });
  vi.stubEnv("EVIDENCE_DESK_SCIFACT_KEY_FILE", keyFile);
  vi.stubEnv("TYPESAFE_API_KEY", "ignored_shell_value");
  vi.stubGlobal("fetch", fetch.mockReset().mockRejectedValue(new Error("No real provider may be used in tests.")));
  const info = { size: Buffer.byteLength(records), isFile: () => true };
  stat.mockReset().mockResolvedValue(info);
  open.mockReset().mockResolvedValue(file);
  file.stat.mockReset().mockResolvedValue(info);
  file.readFile.mockReset().mockResolvedValue(Buffer.from(records));
  file.close.mockReset().mockResolvedValue(undefined);
  pageApi = await import("@/app/benchmarks/search/route");
  mcpApi = await import("@/app/mcp/scifact/route");
});

afterEach(() => {
  rmSync(keyDirectory, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("SciFact mode and entry points", () => {
  it.each([
    { label: "no key file path with a shell key set", name: "EVIDENCE_DESK_SCIFACT_KEY_FILE", value: undefined },
    { label: "missing key file", missing: true },
    { label: "blank key", contents: "TYPESAFE_API_KEY=\n" },
    { label: "whitespace key", contents: 'TYPESAFE_API_KEY="  "\n' },
    { label: "invalid key", contents: 'TYPESAFE_API_KEY="two words"\n' },
    { label: "nonprivate key file", permissions: 0o644 },
    { label: "Vercel with a key", name: "VERCEL", value: "1" },
    { label: "Vercel preview with a key", name: "VERCEL_ENV", value: "preview" },
    { label: "not launched locally", name: "EVIDENCE_DESK_REVIEW_PORT", value: undefined },
  ])("fails closed for $label without loading the corpus or calling JEV", async (testCase) => {
    if (testCase.name) vi.stubEnv(testCase.name, testCase.value);
    if (testCase.contents) writeFileSync(keyFile, testCase.contents);
    if (testCase.permissions) chmodSync(keyFile, testCase.permissions);
    if (testCase.missing) rmSync(keyFile);
    const status = await pageApi.GET(new Request(path, { headers }));
    expect(await status.json()).toEqual({ mode: "showcase" });
    expect(status.headers.get("cache-control")).toBe("no-store");
    expect((await pageApi.POST(request({ query }))).status).toBe(404);
    expect((await pageApi.POST(request({ query, rerank: true }))).status).toBe(404);
    expect((await callMcp("tools/list")).status).toBe(404);
    expect(stat).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("enables and disables search as the key file changes without contacting JEV", async () => {
    const mode = async () => (await pageApi.GET(new Request(path, { headers }))).json();
    expect(await mode()).toEqual({ mode: "ready" });
    writeFileSync(keyFile, "TYPESAFE_API_KEY=\n");
    expect(await mode()).toEqual({ mode: "showcase" });
    writeFileSync(keyFile, "TYPESAFE_API_KEY=" + key + "\n");
    expect(await mode()).toEqual({ mode: "ready" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects other hosts, other origins, unknown fields and unbounded input before accessing the corpus", async () => {
    expect((await pageApi.POST(request({ query }, { host: "localhost:3113" }))).status).toBe(403);
    expect((await pageApi.POST(request({ query }, { origin: "https://not-local.invalid" }))).status).toBe(403);
    expect((await pageApi.POST(request({ query }, { "sec-fetch-site": "same-site" }))).status).toBe(403);
    expect((await pageApi.POST(request({ query, rerank: true }, { "sec-fetch-site": "none" }))).status).toBe(403);
    expect((await pageApi.POST(request({ query, path: "/other" }))).status).toBe(400);
    expect((await pageApi.POST(request({ query, key }))).status).toBe(400);
    expect((await pageApi.POST(request({ query: "a".repeat(321) }))).status).toBe(400);
    expect((await pageApi.POST(request({ query: "a".repeat(4097) }))).status).toBe(413);
    const forbidden = new Request(origin + "/mcp/scifact", {
      method: "POST", headers: { host, origin: "https://not-local.invalid" },
    });
    expect((await mcpApi.POST(forbidden)).status).toBe(403);
    expect(open).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not rerank when the corpus is absent or its bytes do not match the pin", async () => {
    stat.mockRejectedValueOnce(new Error("Missing corpus"));
    const status = await pageApi.GET(new Request(path, { headers }));
    expect(await status.json()).toEqual({ mode: "corpus_required" });
    file.readFile.mockResolvedValueOnce(Buffer.from(records + "\n"));
    expect((await pageApi.POST(request({ query, rerank: true }))).status).toBe(503);
    expect(file.close).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns identical bounded BM25 results in the manual route and MCP, without calling JEV", async () => {
    const manual = await (await pageApi.POST(request({ query }))).json();
    expect(manual).toMatchObject({ method: "bm25", source: "BEIR SciFact" });
    expect(manual.results).toHaveLength(10);
    expect(manual.results[0]).toMatchObject({ rank: 1, documentId: "100" });
    expect(manual.results.every((item: { excerpt: string }) => item.excerpt.length <= 1600)).toBe(true);
    const listed = await (await callMcp("tools/list")).json();
    expect(listed.result.tools.map((item: { name: string }) => item.name)).toEqual(["search_scifact", "get_scifact_rerank"]);
    const mcp = await (await callMcp("tools/call", { name: "search_scifact", arguments: { query } })).json();
    expect(mcp.result.structuredContent).toEqual(manual);
    const invalid = await (await callMcp("tools/call", { name: "search_scifact", arguments: { query, rerank: true } })).json();
    expect(invalid.error.code).toBe(-32602);
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][0]).toMatch(/\.local\/benchmarks\/beir-scifact\/data\/corpus\.jsonl$/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("approved reranking", () => {
  it("sends one bounded mock call and shares its order read-only, without exposing the key", async () => {
    fetch.mockImplementation(async (_url, init) => mockJudgments(init));
    const before = await (await pageApi.POST(request({ query }))).json();
    const response = await pageApi.POST(request({ query, rerank: true }));
    const after = await response.json();
    expect(after.method).toBe("jev-1.13.0");
    expect(after.results.map((item: { documentId: string }) => item.documentId)).toEqual(
      before.results.map((item: { documentId: string }) => item.documentId).reverse(),
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(JSON.stringify(after)).not.toContain(key);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("https://api.typesafe.ai/v1/systemone", expect.objectContaining({
      method: "POST", redirect: "error", cache: "no-store", headers: expect.objectContaining({ Authorization: "Bearer " + key }),
    }));
    const body = String(fetch.mock.calls[0][1]?.body);
    expect(Object.keys(JSON.parse(body).questions)).toHaveLength(10);
    expect(body).not.toContain(key);
    expect(Buffer.byteLength(body)).toBeLessThan(45_000);
    const mcp = await (await callMcp("tools/call", { name: "get_scifact_rerank", arguments: { resultId: after.resultId } })).json();
    expect(mcp.result.structuredContent).toEqual(after);
    expect(await (await pageApi.POST(request({ resultId: after.resultId }))).json()).toEqual(after);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 600_001);
    try {
      expect((await pageApi.POST(request({ resultId: after.resultId }))).status).toBe(404);
    } finally {
      vi.restoreAllMocks();
    }
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(["provider error", "malformed output", "oversized output", "timeout"])("keeps BM25 after %s, with no retries", async (failure) => {
    if (failure === "timeout") fetch.mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    else if (failure === "oversized output") fetch.mockResolvedValue(new Response("a".repeat(65537)));
    else fetch.mockResolvedValue(Response.json({ bad: key }, { status: failure === "provider error" ? 401 : 200 }));
    const before = await (await pageApi.POST(request({ query }))).json();
    const after = await (await pageApi.POST(request({ query, rerank: true }))).json();
    expect(after).toEqual({ ...before, rerankUnavailable: true });
    expect(JSON.stringify(after)).not.toContain(key);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does not dispatch an overlapping rerank or a rerank with no candidates", async () => {
    const none = await (await pageApi.POST(request({ query: "zzzzzz", rerank: true }))).json();
    expect(none).toMatchObject({ method: "bm25", results: [] });
    expect(fetch).not.toHaveBeenCalled();
    let complete: (value: Response) => void = () => undefined;
    fetch.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    const first = pageApi.POST(request({ query, rerank: true }));
    try {
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
      expect((await pageApi.POST(request({ query, rerank: true }))).status).toBe(409);
    } finally {
      complete(Response.json({}, { status: 429 }));
      await first;
    }
    expect(fetch).toHaveBeenCalledOnce();
  });
});
