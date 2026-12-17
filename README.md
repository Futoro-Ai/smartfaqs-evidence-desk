# SmartFAQs Evidence Desk

SmartFAQs Evidence Desk is a complete synthetic-data application for exploring
how a person and an AI agent can investigate the same source material through
WebMCP. The visible workspace and the agent-facing tools share one fixed,
schema-validated capability layer. Its editable knowledge is an Open Knowledge
Format (OKF) v0.2 Markdown hierarchy compiled into the same bounded runtime
catalog used by the page, WebMCP, and MCP endpoint.

**Live application:** [smartfaqs-evidence-desk.vercel.app](https://smartfaqs-evidence-desk.vercel.app/)

**Project:** [LuigiFischer.me/EvidenceDesk](https://luigifischer.me/EvidenceDesk) traces the path from document chat to SciFact retrieval.

**Working paper 0.15:** [Finding the Paper Is Not Ranking It First](https://luigifischer.me/EvidenceDesk#paper)
([PDF](docs/research/Evidence-Desk-SciFact-Draft-0.15.pdf) · [Markdown](docs/research/Evidence-Desk-SciFact-Draft-0.15.md))

**Benchmark reviewers:** [Open the SciFact scorecard](https://evidencedesk.luigifischer.me/benchmarks) for results and local reproduction instructions.

The [SciFact search workspace](https://evidencedesk.luigifischer.me/benchmarks#search-scifact)
includes a saved example and manual, MCP, and WebMCP setup instructions.
Interactive BM25 search and optional JEV reranking run only on a local
installation configured with the reviewer's own key. The hosted page cannot
search, receive a key, or make JEV calls.

Reviewers can also [run a fresh SciFact benchmark locally](docs/BENCHMARKS.md#run-the-full-live-benchmark-locally)
with their own private JEV key file and explicit approval. The separate
offline replay remains keyless.

The demo includes:

- a working evidence search and review interface;
- imperative WebMCP tools registered in the top-level page;
- a standards-oriented MCP Streamable HTTP endpoint at `/mcp`;
- bounded text and table evidence from three fictional policy sources;
- source-scoped citation selection and human answer approval;
- a sanitized evidence packet export;
- an inspectable OKF knowledge bundle organized by source and section;
- first-class heading concepts with bounded structural rollups and nested routing;
- a reusable, fail-closed Docling JSONL-to-OKF conversion module;
- source-scoped fielded BM25 over text, metadata, headings, and table fields;
- a SciFact results view and local SciFact, BRIGHT Robotics, and OKF benchmarks;
- an ICM-style workflow plus sanitized artifacts from local benchmark runs;
- unit, protocol, build, and browser-level checks.

No SmartFAQs production service, customer document, credential, private
repository code, or private development tool is included or contacted.

## Quick Start

Requirements:

- Node.js 22 LTS (22.18 or later for the benchmark scripts) or a newer supported LTS
- npm 10 or newer

```bash
git clone https://github.com/Futoro-AI/smartfaqs-evidence-desk.git
cd smartfaqs-evidence-desk
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The synthetic demo does not require an API key, database, or external service.
For local search of the pinned SciFact corpus, see [Search SciFact locally](docs/BENCHMARKS.md#search-scifact-locally).

The shipped corpus is fictional. Private or third-party Docling exports can be
converted only into ignored local output and cannot pass the public-catalog
rights gate without an explicit reviewed metadata change.

## Try the Human Workflow

1. Select **Northstar Employee Handbook**.
2. Search for `annual leave after five years`.
3. Inspect the annual leave table and accrual-method text.
4. Add both evidence items to the review set.
5. Stage this answer:

   > Employees with 5-9 completed years receive 104 hours, or 13 days, of
   > annual leave. It is credited in equal increments each biweekly pay period.

6. Approve or reject the staged answer.
7. Copy or download the sanitized evidence packet.

## Try It With ChatGPT WebMCP

WebMCP requires a compatible browser environment and a secure context, such as
the HTTPS demo or a supported loopback origin. Open the live application from
ChatGPT's browser and ask:

```text
Use the tools on this page. Select the Northstar Employee Handbook, check its
evidence readiness, and find the annual leave allowance and accrual method for
an employee with five completed years. Stage an answer with the evidence you
used, but leave the final decision to me.
```

Agent-triggered actions are reflected in the same visible interface. The agent
can stage an answer, but it cannot approve it.

See [WebMCP Guide](docs/WEBMCP.md) and [Tool Reference](docs/TOOL_REFERENCE.md).

## Use the MCP Endpoint

The same fixed capability registry is available over Streamable HTTP:

```text
https://smartfaqs-evidence-desk.vercel.app/mcp
```

The endpoint supports MCP initialization, tool discovery, and tool calls. It
does not expose a generic command, arbitrary URL fetch, filesystem access, or
credential access. See [MCP Endpoint Guide](docs/MCP.md) for examples.

## SciFact Results and Local Replay

Evidence Desk retrieves from 5,183 public abstracts with BM25F and BGE, fuses
the lists into 100 candidates, then applies JEV 1.13 full-abstract scoring,
source grading on the top 20, and pairwise ordering within the final ten.
The [benchmark scorecard](https://evidencedesk.luigifischer.me/benchmarks)
and the local replay report different runs by design.

| SciFact run (300 claims) | nDCG@10 (0–100) | Hit@1 / 5 / 10 | What was run |
| --- | ---: | --- | --- |
| Historical saved-pool replay | 83.42 | 219 / 271 / 286 | Keyless replay: 5,940 archived request hashes verified; no new JEV calls. |
| Fresh uniform full retrieval | **83.77** | 221 / 270 / 287 | Rebuilt candidate pools from the corpus; 5,882 fresh JEV requests. Source of the stage and tournament analysis. |
| Fresh MTEB native-cache run | **83.51** | 220 / 268 / 287 | Separate full retrieval; 5,892 fresh requests. MTEB recorded the native result, model metadata, and run settings. |

Both fresh runs retrieved an annotated abstract in the top 100 for 294/300
claims (98.0%). Neither score is an awarded leaderboard rank. Public test
claims, labels, and errors informed the design; the two fresh runs used the
same frozen rule for every claim and did not provide labels to the ranker.
The offline replay button reproduces **83.42**, not either fresh run. A live
rerun uses new provider judgments and need not return the identical score.

On macOS or Linux, follow the [reviewer quickstart](docs/BENCHMARKS.md#set-up-the-local-reviewer)
from an installed checkout. Setup prepares the pinned dataset, model, Python
environments, replay receipts, and local configuration.

```bash
npm run benchmark:setup
npm run benchmark:reviewer
```

Open [local Benchmarks](http://127.0.0.1:3113/benchmarks) to replay manually,
via local MCP, or via WebMCP. No key is needed for replay. To enable
interactive search and paid live runs, enter your own `TYPESAFE_API_KEY` once
in the generated private `.env.local` file. Paid runs require separate browser
approval. The hosted site only shows results and instructions.

The [reviewer package](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/releases/tag/scifact-review-v1)
remains available for direct inspection.

## Commands

```bash
npm run dev        # local development server
npm run lint       # ESLint
npm test           # Vitest unit and protocol tests
npm run okf:check  # validate OKF and confirm the catalog is current
npm run okf:compile # regenerate the catalog after approved knowledge edits
npm run benchmark:setup # prepare and build the local SciFact reviewer
npm run benchmark:scifact:prepare # download SciFact into ignored local storage
npm run benchmark:scifact:smoke   # run the fixed first-50-query retrieval check
npm run benchmark:scifact         # run the full labeled development benchmark
npm run benchmark:okf -- --bundle-path <path> --gold-path <path>
npm run build      # production build
npm run test:e2e   # Playwright browser tests
npm run check      # lint, unit tests, and production build
```

Playwright uses installed Google Chrome locally. The
[CI workflow](.github/workflows/ci.yml) installs Playwright Chromium before
running the desktop and mobile tests.

## Project Map

```text
src/app/                    Next.js workspace, Benchmarks page, and MCP routes
knowledge/northstar/        Editable OKF v0.2 synthetic knowledge bundle
scripts/okf/                OKF compiler, validator, and Docling converter
scripts/benchmarks/         Local-only public retrieval benchmark adapters
benchmarks/                 Benchmark recipes, baselines, and reviewer package
src/lib/benchmarks/          Public result aggregates and loopback-only runner
src/data/                   Generated deterministic runtime catalog
src/lib/capabilities/       Shared schemas and deterministic tool behavior
src/lib/webmcp/             Browser WebMCP registration adapter
src/lib/mcp/                Streamable HTTP MCP adapter
workflows/retrieve/         ICM-style inspectable retrieval stages
docs/                       Public architecture and usage documentation
```

## Design Boundaries

- Every tool is explicitly named and schema validated.
- Searches are limited to one selected synthetic source, at most three matched
  navigation sections, and at most five bounded evidence results.
- Public builds accept only stable concepts marked `synthetic_public_demo`.
- Chunk reads fail closed if the chunk is outside the selected source.
- Agent tools cannot approve or reject a staged answer.
- Evidence exports contain labels and counts, not raw evidence bodies.
- Remote MCP browser origins are checked against `MCP_ALLOWED_ORIGINS`.
- The interface remains fully usable without an agent.

See [OKF and Interpretable Retrieval](docs/OKF_ICM.md),
[Retrieval Benchmarks](docs/BENCHMARKS.md),
[Architecture](docs/ARCHITECTURE.md), and [Security Policy](SECURITY.md).

## Challenge Entry

This standalone application was created for the 2026 OpenAI WebMCP Challenge.
Submission notes, evidence, and the short demo script are in
[CHALLENGE.md](CHALLENGE.md) and [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## License

Source code is licensed under the [Apache License 2.0](LICENSE). The license
permits commercial use. The Futoro-AI and SmartFAQs names and marks remain
subject to [TRADEMARKS.md](TRADEMARKS.md).
