"use client";

import { ArrowDown, ArrowUpRight, Check, CircleAlert, Clock, Download, FlaskConical, Play } from "lucide-react";
import { useEffect, useState } from "react";

import { benchmarkTools, stages, startInput, statusInput, type ReplayStatus } from "@/lib/benchmarks/contracts";
import { benchmarkDisclosureUrl, formatNdcg10, repositoryUrl, reviewerGuideUrl, reviewerPackage, sciFactFresh, sciFactReference } from "@/lib/benchmarks/reference";
import { isWebMcpAvailable, type WebMcpModelContext } from "@/lib/webmcp/adapter";
import styles from "./page.module.css";
import SciFactSearch from "./scifact-search";
import LiveBenchmark from "./live-benchmark";

async function accessReplay(init?: RequestInit, runId?: string): Promise<ReplayStatus> {
  const url = "/benchmarks/replay" + (runId ? "?runId=" + encodeURIComponent(runId) : "");
  const response = await fetch(url, { cache: "no-store", ...init });
  if (!response.ok) throw new Error("The local benchmark runner could not respond.");
  return response.json();
}

const failureMessages = {
  start_failed: "The runner could not start. Check the local configuration and runner log.",
  replay_failed: "The replay stopped before verification. Check runner.log for the failed check.",
  verification_failed: "The run did not produce a matching verification receipt.",
  timed_out: "The local replay exceeded its 30-minute time limit.",
};

export default function BenchmarksPage() {
  const [status, setStatus] = useState<ReplayStatus>();
  const [notice, setNotice] = useState("");
  const [starting, setStarting] = useState(false);
  const [webMcp, setWebMcp] = useState(false);
  const [origin, setOrigin] = useState("");
  const available = status?.available === true;
  const reviewerOrigin = available && origin ? origin : "http://127.0.0.1:3113";
  const run = status?.run;
  const active = stages.findIndex(({ id, total }) => (run?.counts[id] ?? 0) < total);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await accessReplay({ signal: controller.signal });
        if (!controller.signal.aborted) {
          setStatus(next);
          setOrigin(window.location.origin);
          setNotice((current) => current === "The local runner is unreachable." ? "" : current);
          if (!next.available) return;
        }
      } catch {
        if (!controller.signal.aborted) setNotice("The local runner is unreachable.");
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 1000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!available || !isWebMcpAvailable()) return;
    const context = (document as Document & { modelContext: WebMcpModelContext }).modelContext;
    const controller = new AbortController();
    async function register() {
      try {
        for (const tool of benchmarkTools) {
          if (controller.signal.aborted) return;
          await context.registerTool({
            ...tool,
            async execute(input: unknown) {
              if (controller.signal.aborted) throw new Error("Benchmark tools are no longer registered.");
              const init = { signal: controller.signal };
              let result: ReplayStatus;
              if (tool.name === "start_scifact_replay") {
                startInput.parse(input ?? {});
                result = await accessReplay({ ...init, method: "POST" });
                setStatus(result);
              } else {
                result = await accessReplay(init, statusInput.parse(input ?? {}).runId);
              }
              return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
            },
          }, { signal: controller.signal });
        }
        if (!controller.signal.aborted) setWebMcp(true);
      } catch {
        controller.abort();
      }
    }
    void register();
    return () => controller.abort();
  }, [available]);

  async function start() {
    setStarting(true);
    setNotice("");
    try {
      setStatus(await accessReplay({ method: "POST" }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not start the offline replay.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}><FlaskConical size={17} aria-hidden="true" /> SmartFAQs Evidence Desk</span>
        <a className={styles.textLink} href={repositoryUrl}>
          GitHub repository <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </header>
      <section className={styles.reference} aria-labelledby="benchmark-heading">
        <div className={styles.summary}>
          <div>
            <p className={styles.eyebrow}>MTEB REHEARSAL</p>
            <h1 id="benchmark-heading">SciFact retrieval benchmark</h1>
            <p>Fresh full-retrieval result. Evidence Desk rebuilt candidates from the SciFact corpus for every query and ranked them with fresh JEV 1.13 judgments. Not submitted to MTEB.</p>
          </div>
          <a className={styles.textLink} href="#live-runner">Run the official benchmark locally <ArrowDown size={15} aria-hidden="true" /></a>
        </div>
        <dl className={styles.results} aria-label="Fresh full-retrieval result">
          <div><dt>nDCG@10</dt><dd>{formatNdcg10(sciFactFresh.score.ndcg10)}</dd></div>
          <div><dt>Hit@1 / 5 / 10</dt><dd>{sciFactFresh.score.hits.join(" / ")}</dd></div>
          <div>
            <dt>Candidate coverage (Hit@100)</dt>
            <dd>{sciFactFresh.hit100}/{sciFactFresh.queries} ({(100 * sciFactFresh.hit100 / sciFactFresh.queries).toFixed(1)}%)</dd>
          </div>
          <div><dt>Fresh JEV requests</dt><dd>{sciFactFresh.requests.toLocaleString("en-US")}</dd></div>
        </dl>
        <table className={styles.stageTable}>
          <caption>Fresh run: ranking stage results</caption>
          <thead><tr><th scope="col">Stage</th><th scope="col">nDCG@10</th><th scope="col">Hit@1 / 5 / 10</th></tr></thead>
          <tbody>
            {sciFactFresh.stages.map(({ label, ndcg10, hits }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td><meter className={styles.scoreBar} min={0} max={1} value={ndcg10} aria-hidden="true" />{formatNdcg10(ndcg10)}</td>
                <td>{hits.join(" / ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={styles.note}>nDCG@10 rewards placing relevant abstracts higher in the first ten results, on a 0-100 scale. Hit counts show how many of the 300 queries had at least one judged-relevant abstract at each cutoff. Hit@100 measures coverage across the full candidate pool.</p>
        <p className={styles.note}>The fresh run took {sciFactFresh.elapsed} and cost ${sciFactFresh.meteredUsd.toFixed(2)} in metered JEV usage, with no retries or fallbacks. A local MTEB rescore reproduced the result without new provider calls.</p>
        <p id="benchmark-disclosure" className={styles.note}>
          <strong>Prior test-set inspection.</strong> We reviewed public queries, relevance labels, and ranking errors during development. In one pilot, we selected 20 queries by observed gold ranks. Its special request batching was inadvertently retained in an earlier run and removed before this fresh run. Every query now compares only pairs from its final ten, in both directions. The ranker received no gold labels. This was not an untouched or zero-shot evaluation.{" "}
          <a href={benchmarkDisclosureUrl}>Read the historical replay disclosure</a>.{" "}
          <a href="https://github.com/embeddings-benchmark/mteb/discussions/6150#discussioncomment-20243087">MTEB maintainer discussion</a>.
        </p>
        <h2 className={styles.sectionTitle}>Historical offline replay</h2>
        <dl className={styles.results} aria-label="Historical offline replay result">
          <div><dt>nDCG@10</dt><dd>{formatNdcg10(sciFactReference.score.ndcg10)}</dd></div>
          <div><dt>Hit@1 / 5 / 10</dt><dd>{sciFactReference.score.hits.join(" / ")}</dd></div>
          <div><dt>Exact hash matches</dt><dd>{sciFactReference.matchedHashes.toLocaleString("en-US")}</dd></div>
          <div><dt>New JEV requests</dt><dd>{sciFactReference.providerCalls}</dd></div>
        </dl>
        <p className={styles.note}>The hosted site is a showcase. The offline replay button and reviewer downloads below are for this historical result, not the fresh run.</p>
      </section>

      <LiveBenchmark />

      <SciFactSearch />

      <section id="reviewer-package" className={styles.section} aria-labelledby="reviewer-heading">
        <div className={styles.summary}>
          <div>
            <h2 id="reviewer-heading">Reviewer package</h2>
            <p>Inspect or rescore the historical 83.42 rankings. Local setup already fetches the receipts needed for that offline replay.</p>
          </div>
          <a className={styles.run} href={reviewerPackage.archive}>
            <Download size={16} aria-hidden="true" /> Download reviewer package
          </a>
        </div>
        <ul className={styles.artifacts}>
          {reviewerPackage.links.map(({ label, href }) => (
            <li key={label}><a href={href} className={styles.textLink}>{label}</a></li>
          ))}
        </ul>
        <p className={styles.note}>The original run ranked frozen candidate pools. The offline replay rebuilds those pools and reuses only exact-match judgments. Neither is a fresh end-to-end retrieval submission.</p>
      </section>

      <section id="local-runner" className={styles.section} aria-labelledby="runner-heading">
        <div className={styles.summary}>
          <div>
            <h2 id="runner-heading">Run the offline benchmark</h2>
            <p>Reproduce the historical 83.42 result on your machine. No JEV key is needed.</p>
          </div>
          <button type="button" className={styles.run} onClick={start}
            disabled={!available || starting || run?.state === "running"}>
            <Play size={16} aria-hidden="true" /> Run offline replay
          </button>
        </div>

        <div className={styles.status}>
          <span role="status">
            {notice || (run?.state === "failed" && run.error ? failureMessages[run.error]
              : run?.state === "passed" ? "Replay verified"
              : run?.state === "running" ? "Replay running"
              : available ? "Ready to run"
              : status ? "Start the local reviewer runner to enable replay." : "Checking local runner...")}
          </span>
          {run && <span>{run.elapsedSeconds}s elapsed</span>}
        </div>

        <div className={styles.setup}>
          <h3>Install locally</h3>
          <p>On macOS or Linux, install Node.js 22.18+, npm 10+, <code>uv</code>, and <code>unzip</code>. Run these commands from a local checkout of <a href={repositoryUrl + "/tree/main"}>GitHub main</a>. See the <a href={reviewerGuideUrl}>reviewer setup guide</a> for details.</p>
          <pre><code>{"npm ci\nnpm run benchmark:setup\nnpm run benchmark:reviewer"}</code></pre>
          <p>Setup downloads the pinned public inputs, builds the app, and creates the local configuration and a private <code>.env.local</code>. Leave the key blank for offline replay, or <a href="#jev-key">set up a JEV key</a> for search and live runs.</p>
          <p><strong>Manual:</strong> Open <code>{reviewerOrigin}/benchmarks</code> and select <strong>Run offline replay</strong>. Use the loopback address shown by the launcher, not a proxy or tunnel.</p>
          <p><strong>Agent:</strong> Connect MCP to <code>{reviewerOrigin}/mcp/benchmarks</code> or use WebMCP on the local page in a supported browser. Call <code>start_scifact_replay</code> with <code>{"{}"}</code>, then use <code>get_scifact_replay</code> with the returned <code>run.id</code> as <code>runId</code>.</p>
        </div>
      </section>

      {run?.result && (
        <dl className={styles.results} aria-label="Verified replay result">
          <div><dt>nDCG@10</dt><dd>{formatNdcg10(run.result.score.ndcg10)}</dd></div>
          <div><dt>Hit@1 / 5 / 10</dt><dd>{run.result.score.hits.join(" / ")}</dd></div>
          <div><dt>Exact request hashes</dt><dd>{run.result.matchedHashes.toLocaleString("en-US")}</dd></div>
          <div><dt>New JEV calls</dt><dd>{run.result.providerCalls}</dd></div>
        </dl>
      )}

      <section aria-labelledby="stages-heading">
        <h2 id="stages-heading" className={styles.sectionTitle}>Benchmark pipeline</h2>
        <p className={styles.note}>Evidence Desk combines lexical and semantic search with reciprocal-rank fusion (RRF), then applies three JEV 1.13 ranking passes. Offline replay reuses exact-match judgments; a live run requests new ones. MTEB scores the locked rankings against the official labels. Retrieval and reranking do not receive those labels.</p>
        <ol className={styles.stages}>
          {stages.map(({ id, label, detail, total, unit }, i) => {
            const done = run?.counts[id] ?? 0;
            const state = done === total ? "Complete" : i === active && run?.state === "running" ? "Running"
              : i === active && run?.state === "failed" ? "Stopped" : "Pending";
            const scores = run?.result?.stageScores;
            const score = scores && id in scores ? scores[id as keyof typeof scores] : undefined;
            return (
              <li key={id} className={styles.stage} aria-current={state === "Running" ? "step" : undefined}>
                <span className={styles.stepNumber} aria-hidden="true">{i + 1}</span>
                <div className={styles.stageInfo}>
                  <h3>{label}</h3>
                  <p>{detail}</p>
                  {score && <p className={styles.stageScore}>
                    <strong>{formatNdcg10(score.ndcg10)}</strong> nDCG@10 · Hits {score.hits.join(" / ")}
                  </p>}
                  {id === "controls" && run?.result && <p className={styles.stageScore}>Both controls rejected as expected.</p>}
                </div>
                {available && <div className={styles.tracker}>
                  <span data-state={state}>
                    {state === "Complete" ? <Check size={15} aria-hidden="true" /> :
                      state === "Stopped" ? <CircleAlert size={15} aria-hidden="true" /> : <Clock size={15} aria-hidden="true" />}
                    {state}
                  </span>
                  <progress value={done} max={total} aria-label={label + " progress"} />
                  <small>{done.toLocaleString("en-US")} / {total.toLocaleString("en-US")} {unit}</small>
                </div>}
              </li>
            );
          })}
        </ol>
      </section>

      {available && <footer className={styles.footer}>
        <section aria-labelledby="connect-heading">
          <h2 id="connect-heading">Agent access</h2>
          <p>MCP <code>{origin}/mcp/benchmarks</code></p>
          <p>WebMCP {webMcp ? "connected" : "requires a supported local browser"}</p>
        </section>
      </footer>}
    </main>
  );
}
