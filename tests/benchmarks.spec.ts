import { expect, test, type Page } from "@playwright/test";
import { livePlan, liveStages } from "../src/lib/benchmarks/live-contracts";

async function installWebMcpShim(page: Page) {
  await page.addInitScript(() => {
    const tools: Record<string, { execute: (input: unknown) => Promise<unknown> }> = {};
    Object.defineProperty(window, "__evidenceDeskTools", { value: tools });
    Object.defineProperty(document, "modelContext", {
      value: {
        registerTool(tool: { name: string; execute: (input: unknown) => Promise<unknown> }, { signal }: { signal: AbortSignal }) {
          tools[tool.name] = tool;
          signal.addEventListener("abort", () => { delete tools[tool.name]; }, { once: true });
        },
      },
    });
  });
}

test("ordinary deployments show the page without enabling a runner or benchmark tools", async ({ page, request }) => {
  await installWebMcpShim(page);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Evidence review workspace" })).toBeVisible();
  await page.getByRole("link", { name: "Benchmarks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "SciFact retrieval benchmark", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "GitHub repository", exact: true })).toHaveAttribute("href",
    "https://github.com/Futoro-Ai/smartfaqs-evidence-desk");
  const reviewer = page.getByRole("region", { name: "Reviewer package" });
  await expect(reviewer.getByRole("link", { name: "Download reviewer package", exact: true })).toHaveAttribute("href",
    /\/releases\/download\/scifact-review-v1\/evidence-desk-scifact-review-v1\.zip$/);
  await expect(reviewer.getByRole("link", { name: "MTEB result (SciFact.json)", exact: true })).toBeVisible();
  await expect(reviewer.getByRole("link", { name: "Pinned SearchProtocol source", exact: true })).toHaveAttribute("href", /\/blob\/[a-f0-9]{40}\//);
  await expect(page.getByRole("table", { name: "Fresh run: ranking stage results" })).toContainText("83.77");
  const fresh = page.locator('dl[aria-label="Fresh full-retrieval result"]');
  await expect(fresh.getByText("83.77", { exact: true })).toBeVisible();
  await expect(fresh).toContainText("221 / 270 / 287");
  const coverage = fresh.getByText("Candidate coverage (Hit@100)", { exact: true }).locator("..");
  await expect(coverage.getByText("294/300 (98.0%)", { exact: true })).toBeVisible();
  const historical = page.locator('dl[aria-label="Historical offline replay result"]');
  await expect(historical).toContainText("83.42");
  await expect(historical).not.toContainText("Hit@100");
  const disclosure = page.getByRole("region", { name: "SciFact retrieval benchmark" }).locator("#benchmark-disclosure");
  await expect(disclosure).toContainText("removed before this fresh run");
  await expect(disclosure.getByRole("link", { name: "Read the historical replay disclosure" })).toHaveAttribute("href",
    /\/blob\/[a-f0-9]{40}\/benchmarks\/mteb_rehearsal\/submission\/README\.md#prior-inspection-and-limits$/);
  await expect(disclosure.getByRole("link", { name: "MTEB maintainer discussion" })).toHaveAttribute("href",
    "https://github.com/embeddings-benchmark/mteb/discussions/6150#discussioncomment-20243087");
  await expect(page.getByRole("link", { name: "reviewer setup guide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Benchmark pipeline" })).toBeVisible();
  const local = page.locator("#local-runner");
  await expect(local.getByText("npm run benchmark:setup", { exact: false })).toBeVisible();
  await expect(local.getByText("npm run benchmark:reviewer", { exact: false })).toBeVisible();
  await expect(local.getByRole("link", { name: "GitHub main", exact: true })).toHaveAttribute("href",
    "https://github.com/Futoro-Ai/smartfaqs-evidence-desk/tree/main");
  await expect(local.getByRole("link", { name: "set up a JEV key" })).toHaveAttribute("href", "#jev-key");
  await expect(local.getByText("start_scifact_replay", { exact: true })).toBeVisible();
  await expect(local.getByText("get_scifact_replay", { exact: true })).toBeVisible();
  await expect(page.getByText("/absolute/reviewer.json", { exact: false })).toHaveCount(0);
  const search = page.getByRole("region", { name: "Search SciFact" });
  const showcaseNotice = search.getByRole("status");
  await expect(showcaseNotice).toContainText("Search and JEV reranking are disabled here.");
  await expect(showcaseNotice).toContainText("They require a local installation with your own JEV API key.");
  await expect(search.getByRole("link", { name: "Get your own JEV API key", exact: true })).toHaveAttribute("href", "#jev-key");
  await expect(search.getByRole("searchbox", { name: "Question or claim" })).toBeDisabled();
  await expect(search.getByRole("button", { name: "Search SciFact", exact: true })).toBeDisabled();
  await expect(search.getByText("Saved example:", { exact: true })).toBeVisible();
  await expect(search.getByText("codex mcp add evidence-desk-scifact", { exact: false })).toBeVisible();
  await expect(search.getByText("TYPESAFE_API_KEY", { exact: true })).toBeVisible();
  await expect(page.locator("#local-runner").getByRole("status")).toHaveText("Start the local reviewer runner to enable replay.");
  await expect(page.getByRole("button", { name: "Run offline replay" })).toBeDisabled();
  const live = page.getByRole("region", { name: "Run the official SciFact benchmark", exact: true });
  await expect(live.getByRole("button", { name: "Run the official SciFact benchmark", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Run the official benchmark locally" })).toHaveAttribute("href", "#live-runner");
  await live.getByText("Local benchmark setup", { exact: true }).click();
  await expect(live.getByText("npm run benchmark:setup -- --official-only", { exact: false })).toBeVisible();
  await expect(live.getByRole("list", { name: "Native MTEB files" })).toHaveCount(0);
  const keySetup = live.locator("#jev-key");
  await expect(keySetup.getByRole("link", { name: "TypeSafe", exact: true })).toHaveAttribute("href", "https://typesafe.ai/");
  await expect(keySetup.getByRole("link", { name: "API console", exact: true })).toHaveAttribute("href", "https://console.typesafe.ai/keys");
  await expect(live.getByText("TYPESAFE_API_KEY", { exact: true })).toBeVisible();
  await expect(live.getByText("Adding a key does not start a paid run.", { exact: false })).toBeVisible();
  const cap = live.getByText("Runner metering cap", { exact: true });
  await expect(cap.locator("..")).toContainText("5.00 USD");
  await expect(live.getByText("$2.31", { exact: true })).toBeVisible();
  await expect(live.getByText(/A \$5\.00 starting credit should cover one typical run/)).toBeVisible();
  await expect(page.getByText(/MTEB scores the locked rankings against the official labels/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.evaluate(() => Object.keys(window.__evidenceDeskTools))).not.toContain("start_scifact_replay");
  expect(await page.evaluate(() => Object.keys(window.__evidenceDeskTools))).not.toContain("search_scifact");
  expect(await page.evaluate(() => Object.keys(window.__evidenceDeskTools))).not.toContain("get_scifact_live_benchmark");
  expect((await request.post("/benchmarks/live", { data: { action: "prepare" } })).status()).toBe(404);
  expect((await request.get("/benchmarks/live?runId=00000000-0000-4000-8000-000000000000&artifact=SciFact.json")).status()).toBe(404);
  expect((await request.post("/benchmarks/search", { data: { query: "cognition" } })).status()).toBe(404);
  expect((await request.post("/benchmarks/search", { data: { query: "cognition", rerank: true } })).status()).toBe(404);
  expect((await request.post("/mcp/scifact")).status()).toBe(404);
  expect((await request.post("/benchmarks/replay")).status()).toBe(404);
  expect((await request.post("/mcp/benchmarks")).status()).toBe(404);
});

test("only the rehearsal hostname serves the benchmark at its root", async ({ request }) => {
  const headers = { host: "smarfaqs-ai-mteb-rehearsal.vercel.app" };
  const response = await request.get("/", { headers, maxRedirects: 0 });
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>SciFact retrieval benchmark | SmartFAQs Evidence Desk</title>");
  expect(html).toContain("83.77");
  expect(html).toContain("83.42");
  expect(html).toContain('id="benchmark-disclosure"');
  expect(html).toContain("Benchmark pipeline");
  expect(html).toContain("Reviewer package");
  expect(html).toContain("Showcase mode");
  expect(html).toContain("Search SciFact");
  expect(html).toContain("The hosted page cannot start a live benchmark.");
  expect((await request.post("/benchmarks/live", { headers, data: { action: "prepare" } })).status()).toBe(404);
  expect(html).not.toContain("Evidence review workspace");
  expect((await request.post("/benchmarks/replay", { headers })).status()).toBe(404);
  const ordinary = await request.get("/", { headers: { host: "smartfaqs-evidence-desk.vercel.app" } });
  expect(await ordinary.text()).toContain("Evidence review workspace");
});

test("manual and WebMCP controls share visible stage counts and scores", async ({ page }) => {
  await installWebMcpShim(page);
  const id = "dc6bfbd8-858a-4830-922b-3240455b5ae5";
  const finished = { index: 5183, retrieval: 300, full_text: 1899, source_grade: 601, pairwise: 3440, score: 1, controls: 2 };
  const score = { ndcg10: 0.83424, hits: [219, 271, 286] };
  let started = false;
  let passed = false;
  let starts = 0;
  await page.route("**/benchmarks/replay*", (route) => {
    if (route.request().method() === "POST") { starts += 1; started = true; }
    const run = !started ? null : passed
      ? { id, state: "passed", elapsedSeconds: 10, counts: finished,
          result: { score, stageScores: { retrieval: score, full_text: score, source_grade: score, pairwise: score },
            matchedHashes: 5940, providerCalls: 0, controlsPassed: 2 } }
      : { id, state: "running", elapsedSeconds: 1,
          counts: { index: 256, retrieval: 0, full_text: 0, source_grade: 0, pairwise: 0, score: 0, controls: 0 } };
    return route.fulfill({ json: { available: true, run } });
  });
  await page.goto("/benchmarks");
  await expect(page.getByText("WebMCP connected")).toBeVisible();
  const status = page.locator("#local-runner").getByRole("status");
  await page.getByRole("button", { name: "Run offline replay" }).click();
  await expect(status).toHaveText("Replay running");
  await expect(page.getByRole("progressbar", { name: "Build indexes progress" })).toHaveAttribute("value", "256");
  await expect(page.getByRole("button", { name: "Run offline replay" })).toBeDisabled();
  const start = await page.evaluate(() => window.__evidenceDeskTools.start_scifact_replay.execute({}));
  expect(start).toMatchObject({ structuredContent: { run: { id, state: "running" } } });
  const invalid = await page.evaluate(() => window.__evidenceDeskTools.start_scifact_replay.execute({ mode: "live" })
    .then(() => false, () => true));
  expect(invalid).toBe(true);
  expect(starts).toBe(2);
  passed = true;
  await expect(status).toHaveText("Replay verified");
  await expect(page.getByText("Both controls rejected as expected.")).toBeVisible();
  const result = await page.evaluate((runId) => window.__evidenceDeskTools.get_scifact_replay.execute({ runId }), id);
  expect(result).toMatchObject({ structuredContent: { run: { id, result: { score, providerCalls: 0 } } } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("manual and WebMCP SciFact search share ranks, with a human-only rerank button", async ({ page }) => {
  await installWebMcpShim(page);
  const id = "dc6bfbd8-858a-4830-922b-3240455b5ae5";
  const bm25 = { source: "BEIR SciFact", method: "bm25", results: [
    { rank: 1, documentId: "101", title: "Exercise and memory", excerpt: "Study abstract one.", score: 3 },
    { rank: 2, documentId: "102", title: "Exercise and attention", excerpt: "Study abstract two.", score: 2 },
  ] };
  const reranked = { ...bm25, method: "jev-1.13.0", resultId: id, results: [...bm25.results].reverse()
    .map((entry, index) => ({ ...entry, rank: index + 1 })) };
  let approved = 0;
  await page.route("**/benchmarks/search", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { mode: "ready" } });
    const input = route.request().postDataJSON();
    if (input.resultId === id) return route.fulfill({ json: reranked });
    if (input.rerank) approved += 1;
    return route.fulfill({ json: input.rerank ? reranked : bm25 });
  });
  await page.goto("/benchmarks");
  const search = page.getByRole("region", { name: "Search SciFact" });
  await expect(search.getByText("SciFact WebMCP connected.")).toBeVisible();
  await search.getByRole("searchbox", { name: "Question or claim" }).fill("Exercise and cognition");
  await search.getByRole("button", { name: "Search SciFact", exact: true }).click();
  const ranked = search.getByRole("list", { name: "Ranked SciFact abstracts" }).getByRole("listitem");
  await expect(ranked.nth(0)).toHaveAttribute("data-document-id", "101");
  await expect(ranked.nth(1)).toHaveAttribute("data-document-id", "102");
  const fromAgent = await page.evaluate(() => window.__evidenceDeskTools.search_scifact.execute({ query: "Exercise and cognition" }));
  expect(fromAgent).toMatchObject({ structuredContent: bm25 });
  const rejected = await page.evaluate(() => window.__evidenceDeskTools.search_scifact
    .execute({ query: "Exercise and cognition", rerank: true }).then(() => false, () => true));
  expect(rejected).toBe(true);
  expect(approved).toBe(0);
  await search.getByRole("button", { name: "Rerank once with JEV" }).click();
  await expect(ranked.nth(0)).toHaveAttribute("data-document-id", "102");
  await expect(ranked.nth(1)).toHaveAttribute("data-document-id", "101");
  await expect(search.getByText(id, { exact: false })).toBeVisible();
  const shared = await page.evaluate((resultId) => window.__evidenceDeskTools.get_scifact_rerank.execute({ resultId }), id);
  expect(shared).toMatchObject({ structuredContent: reranked });
  expect(approved).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("live benchmark needs explicit approval and keeps its score separate from the replay", async ({ page }) => {
  await installWebMcpShim(page);
  const id = "dc6bfbd8-858a-4830-922b-3240455b5ae5";
  const approvalId = "1c6bfbd8-858a-4830-922b-3240455b5ae5";
  let phase = "ready";
  const actions: object[] = [];
  await page.route("**/benchmarks/live", (route) => {
    if (route.request().method() === "POST") {
      const action = route.request().postDataJSON();
      actions.push(action);
      if (action.action === "prepare") return route.fulfill({ json: { approvalId, expiresAt: Date.now() + 300_000, plan: livePlan } });
      phase = "running";
    }
    const progress = Object.fromEntries(liveStages.map(({ id, total }) => [id, {
      done: id === "full_text" ? 180 : 0, total: id === "full_text" ? 1901 : total,
    }]));
    const score = { ndcg10: 0.80123, hits: [211, 268, 285] };
    const run = phase === "ready" ? null : { id, state: phase, elapsedSeconds: 900, progress,
      ...(phase === "completed" ? { result: { score, stageScores: { retrieval: score, full_text: score, source_grade: score, pairwise: score },
        rankingSha256: "f".repeat(64) },
      usage: { requests: 5967, settled: 5967, inputTokens: 1_000_000, outputTokens: 100_000, meteredCostUsd: 0.042,
        unknownUsage: 0, fallbacks: { full: 0, source: 0, pairwise: 1 } } } : {}) };
    return route.fulfill({ json: { availability: "ready", plan: livePlan, run } });
  });
  await page.goto("/benchmarks");
  const live = page.getByRole("region", { name: "Run the official SciFact benchmark", exact: true });
  await live.getByRole("button", { name: "Run the official SciFact benchmark", exact: true }).click();
  const approval = live.getByRole("group", { name: "Approve this paid run" });
  await expect(approval).toBeVisible();
  await expect(approval.getByText(/Estimated cost: \$2\.31/)).toBeVisible();
  await expect(approval.getByRole("checkbox")).toHaveAccessibleName(/\$5\.00 runner metering cap/);
  await expect(approval.getByRole("button", { name: "Approve and start" })).toBeDisabled();
  expect(actions).toEqual([{ action: "prepare" }]);
  await expect.poll(() => page.evaluate(() => Object.keys(window.__evidenceDeskTools))).toContain("get_scifact_live_benchmark");
  const fromAgent = await page.evaluate(() => window.__evidenceDeskTools.get_scifact_live_benchmark.execute({}));
  expect(fromAgent).toMatchObject({ structuredContent: { availability: "ready", run: null } });
  expect(await page.evaluate(() => window.__evidenceDeskTools.get_scifact_live_benchmark.execute({ action: "start" })
    .then(() => false, () => true))).toBe(true);
  expect(actions).toHaveLength(1);
  await approval.getByRole("checkbox").check();
  await approval.getByRole("button", { name: "Approve and start" }).click();
  await expect(live.getByRole("status")).toHaveText("Live benchmark running");
  expect(actions[1]).toEqual({ action: "start", approvalId, approved: true });
  await expect(live.getByRole("progressbar", { name: "Full-text relevance live progress" })).toHaveAttribute("max", "1901");
  await expect(live.getByRole("button", { name: "Stop live run" })).toBeVisible();
  phase = "completed";
  await expect(live.getByRole("status")).toHaveText("Fresh SciFact result verified");
  await expect(live.getByText("80.12", { exact: true })).toBeVisible();
  const artifacts = live.getByRole("list", { name: "Native MTEB files" });
  for (const name of ["SciFact.json", "model_meta.json", "run_settings.jsonl"]) {
    await expect(artifacts.getByRole("link", { name })).toHaveAttribute("href",
      new RegExp("^/benchmarks/live\\?runId=[a-f0-9-]+&artifact=" + name.replace(".", "\\.") + "$"));
  }
  await expect(live.getByText(/Metered estimate/)).toContainText("$0.042");
  await expect(page.getByRole("table", { name: "Fresh run: ranking stage results" })).toContainText("83.77");
  await expect(page.locator('dl[aria-label="Historical offline replay result"]')).toContainText("83.42");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
