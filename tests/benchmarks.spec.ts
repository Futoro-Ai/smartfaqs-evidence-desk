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
  const feature = page.getByRole("region", { name: "SciFact benchmark" });
  await expect(feature.getByText("83.42", { exact: true })).toBeVisible();
  await feature.getByRole("link", { name: "View Benchmarks" }).click();
  await expect(page.getByRole("heading", { name: "Benchmarks", exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "Ranking stage results" })).toContainText("83.42");
  await expect(page.getByRole("link", { name: "Reviewer setup guide" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Start the local reviewer runner to enable replay.");
  await expect(page.getByRole("button", { name: "Run offline replay" })).toBeDisabled();
  expect(await page.evaluate(() => Object.keys(window.__evidenceDeskTools))).not.toContain("start_scifact_replay");
  expect((await request.post("/benchmarks/replay")).status()).toBe(404);
  expect((await request.post("/mcp/benchmarks")).status()).toBe(404);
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
