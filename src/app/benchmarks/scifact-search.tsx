"use client";

import { ArrowDown, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { repositoryUrl } from "@/lib/benchmarks/reference";
import {
  queryLimit, resultInput, scifactMcpPath, scifactSearchPath, scifactTools, searchInput,
  type SciFactMode, type SciFactResult,
} from "@/lib/scifact/contracts";
import { isWebMcpAvailable, type WebMcpModelContext } from "@/lib/webmcp/adapter";
import styles from "./page.module.css";

const example = "Participating in six months of physical activity improves cognitive functioning.";
const localUrl = "http://127.0.0.1:3113";
const prepare = "npm run benchmark:beir-scifact:prepare";
const setupCommands = `git clone ${repositoryUrl}.git
cd smartfaqs-evidence-desk
npm ci
${prepare}
npm run build
test -f .env.local || cp .env.example .env.local`;
const messages = {
  corpus_required: "The SciFact corpus is not installed. Follow the local setup below.",
  ready: "Local SciFact search ready.",
};
type Packet = { query: string; result: SciFactResult };

async function requestEvidence(input: object, signal?: AbortSignal): Promise<SciFactResult> {
  const response = await fetch(scifactSearchPath, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    cache: "no-store", signal,
  });
  if (!response.ok) {
    if (response.status === 503) throw new Error("The pinned corpus could not be read. Check local setup.");
    if (response.status === 409) throw new Error("A JEV rerank is already running.");
    if ("resultId" in input) throw new Error("This local rerank result is unavailable or expired.");
    throw new Error("Local SciFact search is unavailable.");
  }
  return response.json();
}

export default function SciFactSearch() {
  const [mode, setMode] = useState<SciFactMode>("showcase");
  const [query, setQuery] = useState(example);
  const [packet, setPacket] = useState<Packet>();
  const [pending, setPending] = useState<"search" | "rerank">();
  const [notice, setNotice] = useState("");
  const [webMcp, setWebMcp] = useState(false);
  const [origin, setOrigin] = useState(localUrl);
  const active = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    const abort = new AbortController();
    async function checkMode() {
      const response = await fetch(scifactSearchPath, { cache: "no-store", signal: abort.signal });
      if (!response.ok) return;
      const next: { mode: SciFactMode } = await response.json();
      if (abort.signal.aborted) return;
      setMode(next.mode);
      if (next.mode !== "showcase") setOrigin(window.location.origin);
    }
    void checkMode().catch(() => undefined);
    return () => { abort.abort(); active.current?.abort(); };
  }, []);

  useEffect(() => {
    if (mode !== "ready" || !isWebMcpAvailable()) return;
    const context = (document as Document & { modelContext: WebMcpModelContext }).modelContext;
    const abort = new AbortController();
    async function register() {
      for (const tool of scifactTools) {
        if (abort.signal.aborted) return;
        await context.registerTool({
          ...tool,
          async execute(input: unknown) {
            if (abort.signal.aborted) throw new Error("Local SciFact tools are unavailable.");
            const args = tool.name === "search_scifact" ? searchInput.parse(input) : resultInput.parse(input);
            const result = await requestEvidence(args, abort.signal);
            if ("query" in args && !active.current && !abort.signal.aborted) {
              setQuery(args.query);
              setNotice("");
              setPacket({ query: args.query, result });
            }
            return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
          },
        }, { signal: abort.signal });
      }
      if (!abort.signal.aborted) setWebMcp(true);
    }
    void register().catch(() => abort.abort());
    return () => abort.abort();
  }, [mode]);

  async function run(rerank: boolean) {
    const input = searchInput.safeParse({ query: rerank ? packet?.query : query });
    if (!input.success || mode !== "ready" || active.current) return;
    const abort = new AbortController();
    active.current = abort;
    setPending(rerank ? "rerank" : "search");
    setNotice("");
    try {
      const result = await requestEvidence(rerank ? { ...input.data, rerank: true } : input.data, abort.signal);
      if (!abort.signal.aborted) setPacket({ query: input.data.query, result });
    } catch (error) {
      if (!abort.signal.aborted) setNotice(error instanceof Error ? error.message : "Search unavailable.");
    } finally {
      active.current = undefined;
      if (!abort.signal.aborted) setPending(undefined);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(false);
  }

  const result = packet?.result;
  const ready = mode === "ready";

  return (
    <section id="search-scifact" className={styles.section} aria-labelledby="scifact-search-heading">
      <div className={styles.summary}>
        <div>
          <h2 id="scifact-search-heading">Search SciFact</h2>
          <p>Search the 5,183 scientific abstracts in BEIR SciFact. Results are evidence, not an answer or a benchmark score.</p>
        </div>
        <a className={styles.textLink} href="#scifact-local-setup">Local setup <ArrowDown size={15} aria-hidden="true" /></a>
      </div>
      <p id="scifact-mode" className={mode === "showcase" ? styles.searchNotice : styles.note}
        role="status" aria-label="SciFact search status">
        {mode === "showcase" ? <>
          <strong>Showcase mode.</strong>{" "}This web demo shows what the local app looks like.
          Search and JEV reranking are disabled here. Search only works on a local installation
          configured with your own JEV API key.
        </> : notice || (pending === "search" ? "Searching SciFact..." : pending === "rerank" ? "Reranking with JEV..."
          : result ? `${result.results.length} ${result.results.length === 1 ? "result" : "results"} · ${result.method === "bm25" ? "BM25" : "JEV 1.13"}`
          : messages[mode])}
      </p>
      <form className={styles.searchForm} onSubmit={submit} aria-describedby="scifact-mode">
        <label htmlFor="scifact-query">Question or claim</label>
        <div className={styles.searchActions}>
          <input id="scifact-query" type="search" value={query} maxLength={queryLimit} minLength={2}
            disabled={!ready || !!pending} autoComplete="off" onChange={(event) => setQuery(event.target.value)} />
          <button className={styles.run} disabled={!ready || !!pending || query.trim().length < 2} type="submit">
            <Search size={16} aria-hidden="true" /> Search SciFact
          </button>
        </div>
      </form>
      {!ready && <p className={styles.note}><strong>Saved example:</strong> Benchmark claim 921 ranked SciFact documents
        {" "}1642727, 2424794, and 57574395 first through third. See the <a href="#reviewer-package">locked rankings</a>.
        {" "}<a href="https://github.com/allenai/scifact">SciFact claim source</a>.</p>}
      {result && packet && (
        <div className={styles.setup}>
          <p><strong>Results for:</strong> {packet.query}</p>
          {result.results.length === 0 && <p>No matching abstracts.</p>}
          {result.rerankUnavailable && <p>JEV could not return a valid ranking. The BM25 order is unchanged. An attempted call may still be billed.</p>}
          {result.method === "bm25" && result.results.length > 1 && (
            <div className={styles.searchActions}>
              <p id="scifact-paid-note">Send this query and {result.results.length} bounded excerpts to TypeSafe once. Your organization may be charged.</p>
              <button type="button" className={styles.run} disabled={!!pending} aria-describedby="scifact-paid-note"
                onClick={(event) => { if (event.nativeEvent.isTrusted) void run(true); }}>Rerank once with JEV</button>
            </div>
          )}
          {result.resultId && <p>Share with your agent: <code>{`get_scifact_rerank({"resultId":"${result.resultId}"})`}</code>.
            Available for 10 minutes or until another rerank succeeds.</p>}
          <ol className={styles.searchResults} aria-label="Ranked SciFact abstracts">
            {result.results.map(({ rank, documentId, title, excerpt }) => (
              <li key={documentId} data-document-id={documentId} value={rank}>
                <h3>{title}</h3>
                <small>SciFact {documentId}</small>
                <p>{excerpt}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div id="scifact-local-setup" className={styles.setup}>
        <h3>Run locally</h3>
        <p>Use Node.js 22.18+ and <code>unzip</code>. The setup downloads and checksums public BEIR SciFact data in an ignored local directory. No database, Python, or model download is needed for interactive BM25.</p>
        <pre><code>{setupCommands}</code></pre>
        <p>In <code>.env.local</code>, set <code>TYPESAFE_API_KEY</code> to your own TypeSafe key. Keep that file private and out of Git. Never add the key to Vercel or paste it into a page, chat, or tool call. An empty key leaves interactive search in showcase mode. BM25 only checks that a key is configured; it doesn&apos;t contact TypeSafe.</p>
        <pre><code>npm run benchmark:reviewer</code></pre>
        <p>Open <code>{origin}/benchmarks</code>. Restart the local runner after changing the key. Keep it on loopback; don&apos;t use a tunnel or forward the port.</p>
        <dl className={styles.connect}>
          <div><dt>Manual</dt><dd>Enter a question or claim and select <strong>Search SciFact</strong>. Review the ranked abstracts. Only <strong>Rerank once with JEV</strong> can send them to TypeSafe.</dd></div>
          <div><dt>MCP</dt><dd>Connect a local Streamable HTTP client. In Codex:</dd>
            <dd><pre><code>{`codex mcp add evidence-desk-scifact --url ${origin}${scifactMcpPath}`}</code></pre></dd></div>
          <div><dt>WebMCP</dt><dd>Open the local page in a supported browser with WebMCP enabled. {webMcp ? "SciFact WebMCP connected." : "Use MCP or the manual search if WebMCP is unavailable."}</dd></div>
        </dl>
        <p>For either agent connection, give the agent this task:</p>
        <pre><code>{"Use search_scifact to find evidence for my claim. Answer from the returned abstracts and cite the SciFact document IDs. Say what the evidence does not establish. Do not request paid reranking without my approval."}</code></pre>
        <p>The agent may read a completed rerank only with a result ID you share. Neither agent interface receives the key or starts paid requests. Only public benchmark topics should be entered. The <a href="#local-runner">offline benchmark replay</a> is separate and never needs a key.</p>
      </div>
    </section>
  );
}
