"use client";

import { Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  livePlan, liveStages, liveStatusTool, type LiveApproval, type LiveStatus,
} from "@/lib/benchmarks/live-contracts";
import { startInput } from "@/lib/benchmarks/contracts";
import { formatNdcg10, repositoryUrl } from "@/lib/benchmarks/reference";
import { isWebMcpAvailable, type WebMcpModelContext } from "@/lib/webmcp/adapter";
import styles from "./page.module.css";

const path = "/benchmarks/live";
const initial: LiveStatus = { availability: "showcase", plan: livePlan, run: null };
const statusText = {
  showcase: "Showcase only. The hosted page cannot start a live benchmark.",
  setup_required: "Configure the local benchmark runner and a private JEV key file to enable live runs.",
  key_unavailable: "The local JEV key file is unreadable, insecure, or missing a key.",
  ready: "Ready to review. No JEV requests have been made for this run.",
};
const failureText = {
  start_failed: "The local benchmark process could not start.",
  benchmark_failed: "The benchmark stopped before scoring. Check the local runner log and usage.",
  verification_failed: "The benchmark did not produce a valid score receipt.",
  timed_out: "The run reached its local time limit.",
  budget_cap: "The runner reached its metering limit before completing the benchmark.",
};

async function liveRequest<T>(body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store", signal,
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(body
    ? "The request was not accepted. Check setup, then review the run again."
    : "The local live benchmark runner is unavailable.");
  return response.json();
}

export default function LiveBenchmark() {
  const [status, setStatus] = useState<LiveStatus>(initial);
  const [approval, setApproval] = useState<LiveApproval>();
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const requesting = useRef(false);
  const { plan, run, availability } = status;
  const running = run?.state === "running" || run?.state === "stopping";
  const readWithAgent = availability === "ready" || availability === "key_unavailable";
  const budget = "$" + (approval?.plan.budgetUsd ?? plan.budgetUsd).toFixed(2);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await liveRequest<LiveStatus>(undefined, abort.signal);
        if (abort.signal.aborted) return;
        setStatus(next);
        if (next.availability === "showcase") return;
      } catch {
        if (abort.signal.aborted) return;
      }
      timer = setTimeout(poll, 2000);
    }
    void poll();
    return () => { abort.abort(); clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!readWithAgent || !isWebMcpAvailable()) return;
    const context = (document as Document & { modelContext: WebMcpModelContext }).modelContext;
    const abort = new AbortController();
    async function register() {
      await context.registerTool({
        ...liveStatusTool,
        async execute(input: unknown) {
          if (abort.signal.aborted) throw new Error("Live benchmark status tool is unavailable.");
          startInput.parse(input ?? {});
          const result = await liveRequest<LiveStatus>(undefined, abort.signal);
          return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
        },
      }, { signal: abort.signal });
    }
    void register().catch(() => abort.abort());
    return () => abort.abort();
  }, [readWithAgent]);

  async function act(action: "prepare" | "start" | "cancel") {
    if (requesting.current) return;
    requesting.current = true;
    setPending(true);
    setNotice("");
    try {
      if (action === "prepare") {
        setAgreed(false);
        setApproval(await liveRequest<LiveApproval>({ action }));
      } else if (action === "start" && agreed && approval) {
        setApproval(undefined);
        setStatus(await liveRequest<LiveStatus>({ action, approvalId: approval.approvalId, approved: true }));
      } else if (action === "cancel" && run) {
        setStatus(await liveRequest<LiveStatus>({ action, runId: run.id }));
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The local runner could not respond.");
    } finally {
      requesting.current = false;
      setPending(false);
    }
  }

  return (
    <section id="live-runner" className={styles.section} aria-labelledby="live-runner-heading">
      <div className={styles.summary}>
        <div>
          <h2 id="live-runner-heading">Run full live benchmark</h2>
          <p>Rebuild rankings for all {plan.queries} SciFact queries with fresh JEV judgments. Separate from the keyless replay.</p>
        </div>
        <button type="button" className={styles.run} disabled={availability !== "ready" || running || pending || !!approval}
          aria-expanded={!!approval} onClick={(event) => { if (event.nativeEvent.isTrusted) void act("prepare"); }}>
          <Play size={16} aria-hidden="true" /> Run full live benchmark
        </button>
      </div>
      <p className={styles.note} role="status" aria-label="Live benchmark status">
        {notice || (run?.state === "running" ? "Live benchmark running"
          : run?.state === "stopping" ? "Stopping new requests; waiting for work in progress"
          : run?.state === "completed" ? "Fresh SciFact result verified"
          : run?.state === "cancelled" ? "Run cancelled. In-flight requests might still be billed."
          : run?.error ? failureText[run.error] : statusText[availability])}
      </p>
      <dl className={styles.results} aria-label="Live benchmark plan">
        <div><dt>JEV model</dt><dd>{plan.model}</dd></div>
        <div><dt>Test queries</dt><dd>{plan.queries}</dd></div>
        <div><dt>Estimated live run cost</dt><dd>${plan.estimatedCostUsd.toFixed(2)}</dd></div>
        <div><dt>Runner metering cap</dt><dd>{plan.budgetUsd.toFixed(2)} USD</dd></div>
      </dl>
      <p className={styles.note}>
        The estimate assumes about {plan.estimatedInputTokens / 1e6} million input tokens at ${plan.referenceInputPricePerMillionUsd} per million.
        {" "}A {budget} starting credit should cover one typical run at that rate. Actual usage can vary.
        {" "}The runner starts at most {plan.maxRequestsPerSecond} requests per second and does not retry.
      </p>
      {approval && (
        <fieldset className={styles.approval}>
          <legend>Approve this paid run</legend>
          <p>TypeSafe receives public SciFact claims and candidate abstracts. Your organization may be charged.
            The recorded run made {plan.referenceRequests.toLocaleString("en-US")} requests, about 14 minutes of dispatch at full pace, excluding indexing and scoring.
            Fresh counts and runtime can differ. No automatic retries.</p>
          <p>Estimated cost: ${plan.estimatedCostUsd.toFixed(2)}. The {budget} runner metering cap is not a billing guarantee.</p>
          <label className={styles.approvalCheck}>
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>I authorize this run with my TypeSafe key and a {budget} runner metering cap.</span>
          </label>
          <div className={styles.searchActions}>
            <button type="button" className={styles.run} disabled={!agreed || pending || running}
              onClick={(event) => { if (event.nativeEvent.isTrusted) void act("start"); }}>Approve and start</button>
            <button type="button" className={styles.secondary} onClick={() => { setApproval(undefined); setAgreed(false); }}>Back</button>
          </div>
        </fieldset>
      )}
      {run?.state === "running" && <button type="button" className={styles.secondary} disabled={pending}
        onClick={(event) => { if (event.nativeEvent.isTrusted) void act("cancel"); }}>
        <Square size={14} aria-hidden="true" /> Stop live run
      </button>}
      {run?.result && (
        <dl className={styles.results} aria-label="Fresh live SciFact result">
          <div><dt>nDCG@10</dt><dd>{formatNdcg10(run.result.score.ndcg10)}</dd></div>
          <div><dt>Hit@1 / 5 / 10</dt><dd>{run.result.score.hits.join(" / ")}</dd></div>
          <div><dt>Elapsed time</dt><dd>{run.elapsedSeconds}s</dd></div>
        </dl>
      )}
      {run?.usage && <p className={styles.note}>
        {run.usage.requests.toLocaleString("en-US")} requests, {run.usage.settled.toLocaleString("en-US")} settled,
        {" "}{run.usage.inputTokens.toLocaleString("en-US")} input and {run.usage.outputTokens.toLocaleString("en-US")} output tokens.
        {" "}Metered estimate: ${run.usage.meteredCostUsd.toFixed(3)}. Unknown usage: {run.usage.unknownUsage}.
        {run.usage.fallbacks && <> Fallback queries, relevance / source grade / pairwise: {run.usage.fallbacks.full} / {run.usage.fallbacks.source} / {run.usage.fallbacks.pairwise}.</>}
      </p>}
      {run && !running && !run.usage && <p className={styles.note}>Final usage is unavailable. Check the local receipt folder and TypeSafe usage before starting another run.</p>}
      {run && <ol className={styles.stages} aria-label="Live benchmark stages">
        {liveStages.map(({ id, label, unit, detail }, index) => {
          const { done, total } = run.progress[id];
          const scores = run.result?.stageScores;
          const score = scores && id in scores ? scores[id as keyof typeof scores] : undefined;
          return (
            <li key={id} className={styles.stage}>
              <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
              <div className={styles.stageInfo}>
                <h3>{label}</h3><p>{detail}</p>
                {score && <p className={styles.stageScore}>{formatNdcg10(score.ndcg10)} nDCG@10 · Hits {score.hits.join(" / ")}</p>}
              </div>
              <div className={styles.tracker}>
                {total !== null && <progress value={done} max={total} aria-label={label + " live progress"} />}
                <small>{total === null ? "Waiting for shortlist" : `${done.toLocaleString("en-US")} / ${total.toLocaleString("en-US")} ${unit}`}</small>
              </div>
            </li>
          );
        })}
      </ol>}
      <div className={styles.setup}>
        <p>Use <a href={repositoryUrl + "/tree/main"}>GitHub main</a> for live runs and the <a href="#local-runner">local benchmark setup</a> for the dataset and model.
          {" "}To enable live runs, add <code>liveKeyFile</code> to
          {" "}<code>reviewer.json</code> with the absolute path to an owner-only file containing <code>TYPESAFE_API_KEY</code>.
          Use <code>chmod 600</code> on that file. Do not add the key to Vercel, a browser field, or an agent prompt.</p>
        <p>MCP and WebMCP can read <code>{liveStatusTool.name}</code> locally. Only the reviewer can approve a run from this page.</p>
      </div>
    </section>
  );
}
