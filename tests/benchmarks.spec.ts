import { expect, test, type Page } from "@playwright/test";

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
  await expect(page.getByRole("table", { name: "Ranking stage results" })).toContainText("83.42");
  await expect(page.getByRole("link", { name: "reviewer setup guide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Benchmark pipeline" })).toBeVisible();
  await expect(page.getByText("npm run benchmark:reviewer -- /absolute/reviewer.json", { exact: false })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Start the local reviewer runner to enable replay.");
  await expect(page.getByRole("button", { name: "Run offline replay" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.evaluate(() => Object.keys(window.__evidenceDeskTools))).not.toContain("start_scifact_replay");
  expect((await request.post("/benchmarks/replay")).status()).toBe(404);
  expect((await request.post("/mcp/benchmarks")).status()).toBe(404);
});

test("only the rehearsal hostname serves the benchmark at its root", async ({ request }) => {
  const headers = { host: "smarfaqs-ai-mteb-rehearsal.vercel.app" };
  const response = await request.get("/", { headers, maxRedirects: 0 });
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>SciFact retrieval benchmark | SmartFAQs Evidence Desk</title>");
  expect(html).toContain("83.42");
  expect(html).toContain("Benchmark pipeline");
  expect(html).toContain("Reviewer package");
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
  await page.getByRole("button", { name: "Run offline replay" }).click();
  await expect(page.getByRole("status")).toHaveText("Replay running");
  await expect(page.getByRole("progressbar", { name: "Build indexes progress" })).toHaveAttribute("value", "256");
  await expect(page.getByRole("button", { name: "Run offline replay" })).toBeDisabled();
  const start = await page.evaluate(() => window.__evidenceDeskTools.start_scifact_replay.execute({}));
  expect(start).toMatchObject({ structuredContent: { run: { id, state: "running" } } });
  const invalid = await page.evaluate(() => window.__evidenceDeskTools.start_scifact_replay.execute({ mode: "live" })
    .then(() => false, () => true));
  expect(invalid).toBe(true);
  expect(starts).toBe(2);
  passed = true;
  await expect(page.getByRole("status")).toHaveText("Replay verified");
  await expect(page.getByText("Both controls rejected as expected.")).toBeVisible();
  const result = await page.evaluate((runId) => window.__evidenceDeskTools.get_scifact_replay.execute({ runId }), id);
  expect(result).toMatchObject({ structuredContent: { run: { id, result: { score, providerCalls: 0 } } } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
