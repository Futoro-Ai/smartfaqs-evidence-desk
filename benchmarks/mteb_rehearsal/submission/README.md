# Evidence Desk: SciFact submission candidate

**Draft for review, not submitted to or accepted by MTEB.** Proposed entry: Evidence Desk (hybrid retrieval + JEV 1.13). This is the full ranking system, not a standalone JEV embedding model. The measured task is English text retrieval on the public BEIR SciFact test split, not SciFact stance/rationale verification or a full BEIR/MTEB suite average.

## Result of record

| Run | nDCG@10 (0-100) | Hit@1 | Hit@5 | Hit@10 |
| --- | ---: | ---: | ---: | ---: |
| Earlier frozen replay | 83.13 | 216 | 272 | 287 |
| Fresh JEV 1.13 run | **83.42** | **219** | **271** | **286** |

Hits are counts out of 300. The native main score is **0.83424** (0-1). The value to submit is the unmodified `results/EvidenceDesk__jev113-live/scifact-v1/SciFact.json`, not the rounded display number. A separate historical diagnostic also projected 83.42; it is **not** the source of this result. The weak-pool, veto, missing-relationship and other experimental promotions are excluded.

- 5,183 corpus documents; 100 frozen candidates per query. BM25F and BGE-small-en-v1.5 each supplied up to 100; equal-weight reciprocal rank fusion used k=60. The new run did **not** regenerate embeddings, lexical retrieval or candidate fusion.
- Fresh provider calls scored the full serialized abstract text, graded source relevance in the top 20, then compared the source-graded top ten in both orientations. Include contradictory evidence. Ties retain input stage order; a strict pairwise abstention restores source order. Exact prompts, model revisions, tie rules and data hashes are in `repro/scifact300/recipe.json`; it describes the *historical replay* and is intentionally not rewritten as a live receipt.
- The fresh requests used `jev-1.13.0`. Full text / source grade / pairwise used 1,899 / 601 / 3,440 requests: 5,940 settled, zero retries, peak seven starts per rolling second, no unknown usage, no fallbacks. Metered input/output: 52,777,249 / 2,377,403 tokens. At $0.042 per million input tokens and zero output charge: **$2.216644458**, not an invoice. Runner time: **1,091.961 seconds**. The much shorter `evaluation_time` in SciFact.json measures MTEB scoring the locked orders, not retrieval or provider runtime.

## Prior inspection and limits

The developers repeatedly inspected these public queries, qrels, intermediate ranks, and individual errors while selecting prompts, ordering rules and candidate configurations. Original SciFact development claims overlap the BEIR test queries; that copy is not independent validation. Twenty queries were selected for an earlier pilot using observed benchmark ranks. In the fresh run those same IDs still selected a historical packing exception: pairs from the original and source-graded top-ten lists were packed together; only source-graded top-ten pairs affected the tournament. We disclose this even though no live API request was given the gold labels.

The runner loaded the frozen candidate fixture (which also carries old provider judgments); live responses, not those old scores, determined the new orders. It did not open the qrels. Rankings were locked **before** the offline evaluator opened qrels. This prevents scoring-time leakage; it does not undo development-time inspection. **Do not represent this as a blind holdout, an independently validated gain over 83.13, or evidence of zero-shot performance.** Provider pretraining exposure is unknown. We made no audit-based changes to official relevance labels.

## Reproduce the score without JEV

This archive supports rescoring the locked result and provides the exact run
receipts. The Evidence Desk checkout's `benchmarks/mteb_rehearsal/README.md`
contains the corpus-to-score walkthrough, which uses those receipts to
regenerate and verify the rankings instead. Neither check obtains new JEV
judgments.

**Data attribution.** The historical `scifact300/evaluation.json` fixture
reformats the 339 positive query/document links from the pinned BEIR SciFact
`qrels/test.tsv` into JSON, without changing which pairs are relevant. It
adds Evidence Desk ranking hashes and fallback flags. SciFact is by
[David Wadden et al. (EMNLP 2020)](https://aclanthology.org/2020.emnlp-main.609/);
the [upstream annotation license](https://github.com/allenai/scifact/blob/master/LICENSE.md)
is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The fixture does not include claim text, abstract text, or rationale sentences.

Run these commands from the extracted package root. No provider key or application install is needed. The dataset and optional dependencies are not redistributed; obtaining them may require internet access. Once present, the rescore is offline.

1. Check package integrity: `shasum -a 256 -c SHA256SUMS` (or `sha256sum -c SHA256SUMS`).
2. Use CPython 3.12. Set up the pinned scorer:
   ```sh
   python3.12 -m venv .venv
   .venv/bin/python -m pip install -r repro/requirements.txt
   ```
3. Obtain the [BEIR SciFact archive](https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip). Archive SHA-256: `536e14446a0ba56ed1398ab1055f39fe852686ecad24a6306c80c490fa8e0165`. Set `DATA` to the extracted directory containing `corpus.jsonl`, `queries.jsonl` and `qrels/test.tsv`. Their byte hashes are checked by the scorer. The MTEB task dataset revision is `d56462d0e63a25450459c4f213e49ffdb866f7f9`.
4. Verify the original receipt, dispatch accounting, and ranking digest, then rescore:
   ```sh
   scratch="$(mktemp -d)"
   .venv/bin/python -B repro/scifact_mteb.py "$DATA" "$scratch/rescored.json" --locked-live locked-run
   ```
   Expect native nDCG@10 **0.83424**, hit counts **219 / 271 / 286**, zero scorer provider calls. Compare numeric metrics, not the file hash of a **new** evaluation: date/timing fields can differ. Omitting `--locked-live` would score the older 83.13 replay instead.
5. To inspect the evaluated documents, use `locked-run/rankings-locked.json`: each query has the full-text, source-grade and final top-100 orders, in that order. `locked-run/requests.jsonl` contains dispatch hashes, decisions and usage, not credentials or abstract texts. The final ranking file SHA-256 is `0e87dc3c7aba6bbfdb6d1a26b743403c89bbb855d47c9fe9861570ee221e12d8`.

## Independently rerun the ranker

This is optional, **not** part of verifying the saved result. With Node 22, locally exercise the runner without a key:
```sh
node repro/scifact_live.mjs fake "$DATA" "$scratch/fake"
```
Only with separate authorization for cost and transmission of public passages, a reviewer may supply their own private, owner-readable key file containing `TYPESAFE_API_KEY`. Do not put a key in this package. Use a new output directory and score only after completion:
```sh
node repro/scifact_live.mjs live "$DATA" "$scratch/new-live" "$key_file"
.venv/bin/python -B repro/scifact_mteb.py "$DATA" "$scratch/new-result.json" --locked-live "$scratch/new-live"
```
The cap in this runner is $10.60, max seven requests/sec, zero retries. Stop on unknown usage. A new run can differ in scores, downstream batches, costs, and fallbacks. This reruns ranking from the pinned candidate snapshot; the MTEB adapter scores locked IDs and does not implement general corpus-to-results search.

## Maintainer handoff (not sent)

**Proposed results PR title:** Add Evidence Desk JEV 1.13 on SciFact retrieval (inspected public split)

**Proposed description:** We report a fresh nDCG@10 of 0.83424 for Evidence Desk on 300 public SciFact test queries. JEV scored and reordered precomputed hybrid candidates; MTEB 2.27.36 scored the locked final rankings against unchanged official qrels. We inspected public queries, judgments and errors during system development, including a rank-selected pilot that affected request packing. We do not claim zero-shot or untouched-test performance. The package provides an offline rescore and a separately costed API-backed ranking recipe.

**Before any MTEB submission:**
1. Confirm with maintainers how to classify the inspected split, frozen first-stage candidates, and API-backed multi-stage search protocol. In particular, ask whether they require fresh retrieval from the corpus, a registered runnable search loader, or a non-zero-shot/experiment designation. Do not omit the prior-inspection disclosure if the entry is renamed or reclassified.
2. Confirm author/contact, reference, and immutable public implementation revision. `EvidenceDesk/jev113-live` and `scifact-v1` are local evaluator identifiers, not an upstream registration or published Git tag. Use the [project repository](https://github.com/Futoro-Ai/smartfaqs-evidence-desk) and the exact reviewed commit as the proposed reference. The archive hashes identify the packaged files. The draft cache metadata has no registered loader and does not certify the proprietary provider's training datasets or license.
3. Follow [MTEB model registration](https://docs.mteb.org/contributing/adding_a_model/) and [result submission](https://docs.mteb.org/contributing/submitting_results/) after maintainer guidance and explicit owner authorization. Include the disclosure in both the implementation/model description and the results PR. Only the verified native result and approved metadata belong in the upstream results tree; this entire archive is reviewer material. No push, PR, credentials, or submission command is required to inspect this draft.
