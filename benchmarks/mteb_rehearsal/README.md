# Evidence Desk reviewer package

For the fresh **83.42** run, see the [local MTEB submission draft](submission/README.md).
Build its reviewer archive with `python3 -B build_scifact_submission.py /path/to/original-live-run /path/to/new-package.zip`. No provider call or upstream submission is made.
The Git tree contains a compact historical fixture of candidate IDs, ranking
judgments and [attributed public relevance links](submission/README.md#reproduce-the-score-without-jev).
The claims, abstracts, model weights, raw live receipts and generated reviewer
archive are not checked in.

**Frozen JEV 1.13 cached replay: 83.13 nDCG@10.** This is a reconstruction of
saved decisions on BEIR SciFact, not a fresh retrieval or provider run, an
independent holdout, or an accepted leaderboard result.

| Mode | What it does | Requirements |
| --- | --- | --- |
| Cached replay | Rebuilds and checks all 300 saved candidate rankings | Python 3.12; no dependencies or dataset download |
| MTEB cross-check | Scores the rebuilt final orders with the pinned SciFact evaluator and public qrels | Pinned optional Python environment and the local dataset |
| Synthetic rehearsal | Exercises the evaluator and reviewer report with two invented queries | Same optional Python environment |
| Reproduction dry run | Rebuilds archived JEV request batches and rehearses all three stages | Node.js 22 and the local public dataset; no credentials or network |
| Exact receipt replay (83.42) | Rebuilds retrieval from the corpus, then reconstructs all 5,940 requests and reuses only exact-match judgments | Pinned local dataset, BGE model and original run receipts; no JEV key |
| MTEB SearchProtocol | Lets MTEB supply the corpus and query text, rebuilds retrieval and reranks during evaluation | Same inputs for offline verification; no JEV key |
| Live reproduction | Collects new provider judgments against the frozen candidates | Separate authorization, private JEV key, local public dataset |

## Reproduce 83.42 from the corpus without JEV

Start at the repository root. Obtain the checksum-pinned BEIR SciFact dataset
described below, and the original run's `execution.json` and `requests.jsonl`
from the reviewer archive's `locked-run/` directory. These two receipt files
are not bundled in the source tree. The replay checks their exact SHA-256s
before using them. It does not load the archived rankings or old scores.

Install the app's locked Node dependencies and prepare two separate Python
environments. These setup commands may download public dependencies or
weights; the run itself does not use the network.

```sh
npm ci
bench="$PWD/benchmarks/mteb_rehearsal"
scratch="$(mktemp -d)"
uv venv --python 3.11 "$scratch/bge"
uv pip install --python "$scratch/bge/bin/python" -r "$bench/semantic-requirements.lock.txt"
uv venv --python 3.12 "$scratch/mteb"
uv pip install --python "$scratch/mteb/bin/python" -r "$bench/requirements.txt"

"$scratch/bge/bin/python" -c 'import json,sys; from huggingface_hub import snapshot_download; p=json.load(open(sys.argv[1])); snapshot_download(p["repository"], revision=p["revision"], allow_patterns=list(p["fileSha256"]), local_dir=sys.argv[2])' "$bench/semantic-model.v1.json" "$scratch/model"
```

Set `DATA` to the extracted dataset and `ORIGINAL_RUN` to the receipt
directory. To make the separation between generation and scoring explicit,
give retrieval and replay a directory containing only corpus and query files:

```sh
mkdir "$scratch/unlabeled"
cp "$DATA/corpus.jsonl" "$DATA/queries.jsonl" "$scratch/unlabeled/"
node "$bench/scifact_regenerate.mjs" "$scratch/unlabeled" "$scratch/model" "$scratch/bge/bin/python" "$scratch/retrieval"
node "$bench/scifact_receipt_replay.mjs" "$scratch/unlabeled" "$scratch/retrieval" "$ORIGINAL_RUN" "$scratch/replayed"
"$scratch/mteb/bin/python" -B "$bench/scifact_mteb.py" "$DATA" "$scratch/mteb-result.json" --locked-live "$scratch/replayed"
```

1. `scifact_regenerate.mjs` builds BM25F and BGE indexes from 5,183 abstracts,
   fuses rankings with equal-weight RRF (`k=60`), and locks all 1,109 public
   query pools. It does not read qrels, receipts, or candidate archives.
2. `scifact_receipt_replay.mjs` selects the 300 test-query IDs from the
   dispatch log only after generation. It verifies the ordered pool checksum,
   reuses a judgment only after an exact request hash and identity match, and
   refuses missing or surplus receipts. A built-in check rejects an altered
   request. Expect **1,899 / 601 / 3,440** matches by stage and a ranking lock
   matching the original run byte for byte. There is no live fallback.
3. `scifact_mteb.py` verifies the locked rankings before opening the official
   relevance judgments. Expect **0.83424 nDCG@10** and **219 / 271 / 286**
   Hit@1/5/10 (counts out of 300). Its `benchmark_provider_calls` field
   describes the original recorded calls, not calls made by this replay.

This demonstrates reproducible retrieval and ranking with **recorded**
judgments. It does not demonstrate that the provider would repeat its
judgments live. The [submission draft](submission/README.md) documents prior
test-set inspection and the historical 20-query batching exception.

### Verify the MTEB SearchProtocol adapter

#### Fresh 83.77 retrieval run

The uniform recipe, `jev113-uniform-v2`, rebuilt candidate pools for all
300 SciFact test queries and scored **0.83768 nDCG@10** with **221 / 270 / 287**
Hit@1/5/10. This is a local native MTEB result, not a submitted or accepted
leaderboard entry. The separate historical replay still verifies **83.42**
and uses the existing reviewer downloads.

For the named loader, follow the [local reviewer setup](../../docs/BENCHMARKS.md#set-up-the-local-reviewer).
Then run the keyless mock from the repository root:

```sh
.local/benchmarks/reviewer/mteb/bin/python -B benchmarks/mteb_rehearsal/scifact_mteb_loader.py \
  .local/benchmarks/reviewer/reviewer.json --mock-jev
```

The mock rebuilds retrieval from the corpus and exercises all ranking
stages without any provider calls. It checks the adapter, not JEV quality.
For a fresh paid run, add your own TypeSafe key to the private
`.env.local`, and use the same command with `--live --approve-cap-usd 5.00`
in place of `--mock-jev`. The live runner only accepts the pinned public
dataset, dispatches at most seven requests per second, and does not retry.
The measured run cost about $2.20 and took 21 minutes 32 seconds.

**Prior test-set inspection.** Development used public claims, official
relevance labels and observed errors to choose prompts and ranking rules.
An earlier run inadvertently retained a batching exception from a 20-query
pilot selected using prior gold ranks. The uniform run removed that
exception: every query uses only the 45 pairs in its final ten, in both
orders. The ranker did not receive relevance labels; MTEB used the
unchanged labels for scoring. This was not an untouched or zero-shot test.

#### Historical 83.42 replay

With the same dependencies, model weights, dataset and receipts prepared
above, run the adapter through the pinned MTEB evaluator:

```sh
"$scratch/mteb/bin/python" -B "$bench/scifact_search_protocol.py" \
  "$DATA" "$scratch/model" "$scratch/bge/bin/python" "$scratch/mteb-search" \
  --receipts "$ORIGINAL_RUN"
```

`EvidenceDeskSearch.index()` receives the corpus from MTEB; the Node worker
builds its BM25F and BGE indexes on the first `search()` call. `search()`
receives the text of MTEB's 300 queries and builds the candidate pools and
three JEV stages before returning scores for up to 100 ranked documents
per query. It rejects supplied `top_ranked` candidates and does not receive
the evaluator's relevance judgments or read a saved ranking by query ID.
Rankings are locked before they are returned for scoring.

The offline verifier expects the exact ordered-pool and ranking hashes, all
5,940 request matches, and 0.83424 nDCG@10. Its changed-text and novel-ID
controls must independently retrieve candidates and then fail on missing
exact receipts, without emitting ranked results. See `verification.json`
and `mteb-result.json` in the new output directory.

The [Benchmarks page and local reviewer runner](../../docs/BENCHMARKS.md#run-the-8342-replay-in-evidence-desk)
invoke this same adapter in receipt mode. Manual, MCP, and WebMCP callers
see the same progress counts, verified stage scores, and final result.

The adapter is local and not registered with MTEB. Its optional live
transport requires explicit selection with a private key file and accepts
only the pinned public SciFact corpus and test queries. It uses the existing
JEV 1.13 runner and request/spend limits. A fresh live evaluation and any
upstream submission are separate decisions; receipt mode cannot make live
calls.

The [local Benchmarks page](../../docs/BENCHMARKS.md#run-the-full-live-benchmark-locally)
wraps the live adapter with a separate reviewer approval. To exercise the
same corpus-to-score path offline without approving spend or supplying a
key, use the CLI-only mock transport:

```sh
"$scratch/mteb/bin/python" -B "$bench/scifact_search_protocol.py" \
  "$DATA" "$scratch/model" "$scratch/bge/bin/python" "$scratch/mock-mteb" \
  --mock-jev
```

`fresh-summary.json` must identify `mock_jev_benchmark`, all 300 queries,
and zero provider calls. Its scores verify wiring only, not retrieval or
reranker quality. No app route or agent tool can select this transport.

## Quick start: historical 83.13 replay

Run this from the root of an Evidence Desk checkout containing this package.
No app install, `.env`, model weights, or credentials are needed.

```sh
cd benchmarks/mteb_rehearsal
scratch="$(mktemp -d)"
python3 -BS test_scifact_replay.py
python3 -BS scifact_replay.py --out "$scratch/replay"
```

Open `$scratch/replay/review.json` for the same strict JSON report that a manual
reviewer or an agent can read. It includes the recipe, evidence limits, and the
following local artifacts:

| Artifact | What to check |
| --- | --- |
| `summary.json` | Stage scores, Hit@1/5/10 counts, verification totals, and zero provider usage |
| `stages.json` | All three rebuilt orders per query, pair outcome counts, and fallback flags |
| `rankings.json` | The final order per query |
| `diagnosis.json` | Gold-first misses and whether gold was inside the input candidate pool |

The replay needs a new output directory and writes the reviewer index last.
Without `--out`, it verifies and prints the summary without writing a report.
An altered recipe, changed frozen inputs, or an order mismatch fails the replay.

## Expected replay

The [recipe manifest](scifact300/recipe.json) identifies the ordered hybrid
candidate snapshot, model revision, three historical prompt templates and
criteria, dataset checksums, and expected metrics. The package starts with the
saved ordered pools from BM25F and BGE retrieval fused by reciprocal rank. It
does **not** regenerate retrieval or JEV judgments.

| Stage | nDCG@10 (0-100) | Hit@1 | Hit@5 | Hit@10 |
| --- | ---: | ---: | ---: | ---: |
| Full-text relevance, 100 candidates | 81.36 | 209 | 266 | 285 |
| Source-grade selection, first 20 | 81.96 | 210 | 269 | 287 |
| Bidirectional pairwise ordering, first 10 | **83.13** | **216** | **272** | **287** |

All hits are counts out of 300. Full-text ties retain input order. Source-grade
ties retain full-text order. A pairwise win requires the same winner after
reversing the pair. Other valid comparisons split the point; tournament ties
retain source order. Any strict abstention restores that query's source order,
and positions 11-100 are not changed by the tournament.

The replayer rebuilds rankings before reading the evaluation key. It checks
**900 stage-order digests** and all fallback flags, including **20 queries
that fell back during pairwise ordering** and zero source-stage fallbacks.
The exact local final nDCG@10 is about **83.1319076**. Rank 101 in the diagnosis
is a sentinel for absent from the 100-candidate pool.

## Independent MTEB cross-check

With Python 3.12 and [uv](https://docs.astral.sh/uv/), install the optional
pinned evaluator requirements into an isolated environment. Dependency setup
may use the package registry. The check itself uses no network.

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/python -B scifact_mteb.py /path/to/extracted/scifact "$scratch/mteb-result.json"
```

Point the command at the root of the extracted [BEIR SciFact archive](https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip).
It must contain `corpus.jsonl`, `queries.jsonl`, and `qrels/test.tsv`. The runner
verifies the exact bytes against the recipe, never downloads data, and checks
the installed MTEB and TREC evaluator versions. It scores the rebuilt rankings
using the public qrels for the 300-query **retrieval** test split. Expect the
native score **0.83132** on a 0-1 scale and Hit@1/5/10 **216 / 272 / 287**.
The output is a local evaluator receipt, not an upload or submission.

On macOS with CPython 3.12.0, both offline evaluator commands passed but
emitted OpenMP scratch-file warnings under the sandbox and a dependency
resource-tracker warning at interpreter shutdown. Check the exit status and
the saved score rather than suppressing failures.

## Prior benchmark inspection

The public BEIR SciFact queries, relevance judgments, per-query errors, and
intermediate ranks were inspected while developing and comparing candidates,
prompts, and ranking rules. The earlier 20-query pilot was selected by
observed benchmark ranks. Its retained judgments are part of these **300**
queries, not 20 extra cases. Treat **83.13 as an inspected regression
reference**, not an estimate from an unseen holdout. A missing relevance
annotation does not by itself establish that a source is irrelevant. This is
not the native SciFact verification task, which also scores evidence and stance.

The weak-pool cutoff, no-source-grade-drop veto, and missing-relationship
experiments are **not** included in this ranking recipe or its score.

## Reproduction workflow

### Reproduction dry run

Use the same pinned extracted BEIR archive as above. Only the corpus and query
files are needed by the planner. The separate test checks stage digests against
the archived evaluation record after the dry run.

```sh
node scifact_dry_run.mjs /path/to/extracted/scifact "$scratch/dry-run.json"
SCIFACT_DRY_RUN_REPORT="$scratch/dry-run.json" python3 -BS test_scifact_replay.py
```

The dry run works from the frozen hybrid candidate pools. It reconstructs the
untruncated historical payloads and verifies the request hashes for all three
stages, using retained decisions to advance to the next stage. For the 20
historical pilot queries it preserves the original packing of both top-ten
lists, but the extra pairs do not affect the final rank. No qrels are opened by
the planner. The receipt stores hashes, counts, and estimates, not request text.

The archive matches **5,922 requests** (1,899 full text, 601 source grade, and
3,422 pairwise). The expected provider cost is about **$2.21** for **52.7 million
input tokens** at the [published rate](https://docs.typesafe.ai/models), based
on historical usage per stage. The historical conservative bytes-plus-overhead
reservation was **$10.60**; it is not the current runner cap. These are
estimates, not spend authorization or an invoice.
The modeled runtime is about **14 minutes** at 7 requests/sec, zero retries,
16 in flight, a 1.5-second response assumption and a 90k estimated input-token
rolling cap. Pacing with full conservative reservations instead would take
about **77 minutes** in the same model. Neither estimate includes rebuilding
the retrieval index or corpus download. A live run would need a fresh
organization quota check; request counts, latency, and spend can change when
new judgments change the downstream shortlists.

### Live runner

The fake run below exercises the same stage transitions and response validation
with deterministic fake answers and without a credential. It is a wiring check,
not a score.

```sh
node scifact_live.mjs fake /path/to/extracted/scifact "$scratch/fake-run"
```

Only with separate budget and provider authorization, use the pinned
`jev-1.13.0` live runner. Set `key_file` to the path of a private file
containing `TYPESAFE_API_KEY`; do not put the key value in the command or repo.
For planning, allow **$2.31** at approximately **55 million input tokens**
and $0.042 per million. A **$5.00** starting credit should cover one typical
run at that rate. The current runner's metering cap is **$5.00**, with at
most **7 requests per second** and **no retries**. It stops on unmetered
failures rather than assuming no charge.

```sh
node scifact_live.mjs live /path/to/extracted/scifact "$scratch/live-run" "$key_file"
.venv/bin/python -B scifact_mteb.py /path/to/extracted/scifact "$scratch/live-mteb.json" --locked-live "$scratch/live-run"
```

Live rankings are locked before the evaluator reads qrels. The local execution
receipt records provider-reported usage, elapsed time, and fallbacks. The
live result is separate from the cached 83.13. There is no publication or
submission command.

## Synthetic rehearsal

The two invented queries exercise reporting and fallbacks. They are not
SciFact, hybrid retrieval, or live provider evidence. With the optional
environment above:

```sh
.venv/bin/python -B test_rehearsal.py
.venv/bin/python -B rehearsal.py --out "$scratch/fixture"
```

The [saved example report](example/run.json) is strict JSON; the
[native synthetic evaluator artifact](example/mteb-result.json) retains
undefined auxiliary metrics as NaN. Its expected nDCG@10 is **0.81546**.
