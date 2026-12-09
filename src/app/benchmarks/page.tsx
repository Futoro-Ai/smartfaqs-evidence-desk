"use client";

import { ArrowDown, ArrowLeft, ArrowUpRight, Check, CircleAlert, Clock, FlaskConical, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { benchmarkTools, stages, startInput, statusInput, type ReplayStatus } from "@/lib/benchmarks/contracts";
import { formatNdcg10, reviewerGuideUrl, sciFactReference } from "@/lib/benchmarks/reference";
import { isWebMcpAvailable, type WebMcpModelContext } from "@/lib/webmcp/adapter";
import styles from "./page.module.css";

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
        <Link href="/" className={styles.back}><ArrowLeft size={16} aria-hidden="true" /> Evidence Desk</Link>
        <span><FlaskConical size={16} aria-hidden="true" /> SciFact retrieval benchmark</span>
      </header>
      <section className={styles.reference} aria-labelledby="benchmark-heading">
        <div className={styles.summary}>
          <div>
            <h1 id="benchmark-heading">Benchmarks</h1>
            <h2>SciFact reference result</h2>
            <p>Verified offline replay of recorded JEV 1.13 judgments.</p>
          </div>
          <a className={styles.textLink} href="#local-runner">Reproduce locally <ArrowDown size={15} aria-hidden="true" /></a>
        </div>
        <dl className={styles.results} aria-label="Reference replay result">
          <div><dt>nDCG@10</dt><dd>{formatNdcg10(sciFactReference.score.ndcg10)}</dd></div>
          <div><dt>Hit@1 / 5 / 10</dt><dd>{sciFactReference.score.hits.join(" / ")}</dd></div>
          <div><dt>Test queries</dt><dd>{sciFactReference.queries}</dd></div>
          <div><dt>Exact hash matches</dt><dd>{sciFactReference.matchedHashes.toLocaleString("en-US")}</dd></div>
        </dl>
        <table className={styles.stageTable}>
          <caption>Ranking stage results</caption>
          <thead><tr><th scope="col">Stage</th><th scope="col">nDCG@10</th><th scope="col">Hit@1 / 5 / 10</th></tr></thead>
          <tbody>
            {sciFactReference.stages.map(({ label, ndcg10, hits }) => (
              <tr key={label}><th scope="row">{label}</th><td>{formatNdcg10(ndcg10)}</td><td>{hits.join(" / ")}</td></tr>
            ))}
          </tbody>
        </table>
        <p className={styles.note}>The replay made no new JEV calls. SciFact test queries were inspected during development, so this is neither an independent holdout nor a leaderboard submission.</p>
      </section>

      <section id="local-runner" className={styles.localRunner} aria-labelledby="runner-heading">
        <div className={styles.summary}>
          <div>
            <h2 id="runner-heading">Local benchmark runner</h2>
            <p>Run the same replay on your own machine, manually or through MCP and WebMCP.</p>
            <a className={styles.textLink} href={reviewerGuideUrl}>Reviewer setup guide <ArrowUpRight size={15} aria-hidden="true" /></a>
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
      </section>

      {run?.result && (
        <dl className={styles.results} aria-label="Verified replay result">
          <div><dt>nDCG@10</dt><dd>{formatNdcg10(run.result.score.ndcg10)}</dd></div>
          <div><dt>Hit@1 / 5 / 10</dt><dd>{run.result.score.hits.join(" / ")}</dd></div>
          <div><dt>Exact request hashes</dt><dd>{run.result.matchedHashes.toLocaleString("en-US")}</dd></div>
          <div><dt>New JEV calls</dt><dd>{run.result.providerCalls}</dd></div>
        </dl>
      )}

      {available && <section aria-labelledby="stages-heading">
        <h2 id="stages-heading" className={styles.sectionTitle}>Replay stages</h2>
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
                <div className={styles.tracker}>
                  <span data-state={state}>
                    {state === "Complete" ? <Check size={15} aria-hidden="true" /> :
                      state === "Stopped" ? <CircleAlert size={15} aria-hidden="true" /> : <Clock size={15} aria-hidden="true" />}
                    {state}
                  </span>
                  <progress value={done} max={total} aria-label={label + " progress"} />
                  <small>{done.toLocaleString("en-US")} / {total.toLocaleString("en-US")} {unit}</small>
                </div>
              </li>
            );
          })}
        </ol>
      </section>}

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
