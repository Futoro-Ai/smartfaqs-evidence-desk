---
title: "Finding the Paper Is Not Ranking It First"
subtitle: "A decision-model retrieval study on SciFact"
author: "Luigi Fischer"
date: "December 11, 2026 | Private author review draft 0.12"
lang: en-US
papersize: letter
geometry: [hmargin=0.83in, vmargin=0.73in]
linestretch: 0.97
fontsize: 11pt
colorlinks: true
urlcolor: teal
header-includes:
  - \setlength{\LTcapwidth}{0.9\textwidth}
---

## Abstract

Two fresh retrieval runs on the same 300 public SciFact claims scored **83.77 and 83.51 nDCG@10**. The two runs started with the same 100 candidates for each claim; 294 pools contained a source citation credited by the benchmark. Despite the similar scores, **161 top tens changed membership and another 99 changed order**; only 15 changed the first paper. JEV 1.13 scored complete abstracts, graded the top 20 as evidence sources, then compared the final ten in pairs. In Run A, the full-abstract relevance pass added 11.24 of the pipeline’s 13.35 nDCG points. The final tournament gained nine first-place hits and lost two, from 214 to 221; Run B finished with 220. Only 23 claims changed nDCG@10 between runs. The benchmark measures how well the system retrieves credited citations, not whether it verifies the claim. These are two runs on a test split used during development, not an accepted leaderboard result or a comparison with a dedicated reranker. A separate comparison on native Python candidate pools illustrates the distinction: stock BM25s ranked credited papers better initially, while BM25F supplied JEV a credited paper on two additional claims. Only one of those papers finished in the top ten.

[Project and author’s account](https://luigifischer.me/EvidenceDesk) · [Benchmark scorecard and reviewer setup](https://evidencedesk.luigifischer.me/benchmarks) · [Implementation](https://github.com/Futoro-Ai/smartfaqs-evidence-desk)

## From document chat to a retrieval benchmark

Evidence Desk started as a chat and review interface for a fictional policy handbook. A person and an agent could search the same documents and inspect the passages behind an answer. That raised a question the interface itself couldn’t settle: **which source should a reader open first?** I set answer generation aside and used a benchmark where an ordering could be inspected one paper at a time.

[Original SciFact](https://aclanthology.org/2020.emnlp-main.609/) asks for evidence sentences and a verdict on a scientific claim. I used the narrower [BEIR](https://arxiv.org/abs/2104.08663) retrieval task in [MTEB](https://aclanthology.org/2023.eacl-main.148/): search 5,183 abstracts and return document IDs in order. It does not grade a verdict, a rationale sentence, or the predicted direction of a finding. My target was a score competitive with the top ten on this retrieval task.

**What counts as gold.** The 300 BEIR/MTEB test queries match the [original SciFact development claims](https://github.com/allenai/scifact#dataset) by ID and text. At the pinned revision, all 339 credited claim–abstract pairs match the original `cited_doc_ids` exactly. Only **209 of the 339** also have a separate SciFact support or refutation annotation, and **112 of the 300 claims** have neither kind of annotation. I use *gold paper* to mean a paper credited by the retrieval benchmark, not necessarily a paper independently judged to support or refute the claim. A paper outside that citation list receives no retrieval credit even if it supplies useful evidence.

JEV made three different questions testable through one API: *Is this abstract useful? Does it directly investigate the relationship? Which of these two papers would you read first?* It returns a numeric value, a grade distribution, or a discrete choice, respectively. I built the retrieval and ranking system around JEV; I did not train or fine-tune JEV on SciFact. I could not verify whether SciFact or its source papers appeared in JEV’s original training data. Although [JEV 1.14 was available](https://docs.typesafe.ai/models#current-models), I pinned `jev-1.13.0` rather than changing the model while comparing ranking stages.

The early experiments started from saved shortlists. Moving to full retrieval meant rebuilding each shortlist from the corpus and the claim text. A development pilot deliberately chose 20 claims by observed gold rank to compare the original and source-graded top tens. The pilot grouped their pairwise requests together to avoid scoring shared pairs twice. Its special grouping inadvertently carried over into an earlier 83.45 run. I removed that exception: in both fresh runs analyzed below, **every claim followed the same rule**. I had inspected public claims, relevance judgments, and errors when choosing prompts and stages. Keeping labels out of the final ranker does not make this an untouched or zero-shot evaluation.

## One recipe for every claim

1. **Hybrid retrieval: 5,183 abstracts to 100 candidates.** BM25F searches title, heading, and abstract text. A [BGE-small-en-v1.5 encoder](https://huggingface.co/BAAI/bge-small-en-v1.5/tree/5c38ec7c405ec4b44b94cc5a9bb96e735b38267a) searches for semantic similarity, using each abstract’s best-matching window. Reciprocal-rank fusion (RRF) combines the two lists by rank, not by comparing their raw scores. Keep 100 unique abstracts.
2. **Full-abstract scoring: score all 100.** Given only the claim and one serialized abstract, JEV assigns a relevance value from 0 to 1. Support, contradiction, an exception, or a necessary part of an answer can count. Shared terminology alone is insufficient. Sort by score; ties retain retrieval order. “Full” means the complete abstract, not the full article.
3. **Source grading: reorder the top 20.** JEV grades each abstract as unrelated (0), topical but mismatched (1), useful context or partial evidence (2), or directly investigating the relationship (3). A null or contrary finding can earn 3, as can a directly relevant study design without a reported result. Sort by grade, retaining the preceding order within grades. This reordering selects the ten finalists; it does not discard the other abstracts.
4. **Top-ten pairwise ordering: compare 45 pairs twice.** Each finalist faces the other nine, once in each order. JEV can select A, B, `equal`, or `neither`. If the same paper wins both votes, it earns two points and its opponent zero. If the votes pick different papers or either valid vote is `equal` or `neither`, each paper earns one point. Rank by total points; tied totals retain source-grade order. A missing or invalid vote is not a draw: the query keeps its entire incoming top ten instead. No new paper can enter the ten.

The comparison in both orders, splitting points on disagreement, and breaking ties by the incoming order follow [Qin et al.’s PRP-Allpair procedure (§3.2)](https://aclanthology.org/2024.findings-naacl.97/), with wins worth two points and draws worth one per paper rather than 1 and 0.5. This study tests that aggregation with JEV’s structured choices and a source-graded shortlist; it does not propose a new tournament rule.

\newpage

## Results: finding a credited paper versus putting it first

Run A is the first fresh **uniform** run (83.77); Run B repeats the recipe with the MTEB result cache enabled (83.51). nDCG@10 is on a 0–100 scale and gives more credit for placing a gold paper near the top. Hit@k counts claims with at least one gold paper in the first k positions. A *rival* is a competing finalist, not necessarily an irrelevant paper.

Table: Stage scores for the two fresh runs. Increments use unrounded scores and are relative to the preceding row. Hit counts are at ranks 1 / 5 / 10, out of 300.

| Ranking | A: nDCG | A: gain | A: hits | B: nDCG | B: gain | B: hits |
|:---------------------|------:|-----:|:---------------|------:|-----:|:---------------|
| Hybrid retrieval | 70.42 | – | 176 / 238 / 252 | 70.42 | – | 176 / 238 / 252 |
| Full-abstract scoring | 81.65 | +11.24 | 212 / 265 / 285 | 80.73 | +10.32 | 206 / 263 / 284 |
| Source grading | 82.25 | +0.60 | 214 / 265 / 287 | 81.58 | +0.85 | 208 / 265 / 287 |
| Top-ten tournament | **83.77** | +1.52 | 221 / 270 / 287 | **83.51** | +1.93 | 220 / 268 / 287 |

Each stage improved nDCG in both runs; the size of the improvement differed. The largest increment came from adding pointwise JEV relevance scoring to hybrid retrieval. That comparison does not isolate the effect of using complete instead of truncated abstracts. The 0.92-point gap between runs after relevance scoring narrowed to 0.67 after grading and 0.26 after the tournament. Two runs are not evidence that later stages generally suppress variation. In Run A, 53 claims gained a gold paper at rank one and eight lost one across the pipeline. In all eight losses, a gold paper remained in the final ten.

Of the 124 claims without a gold paper first after retrieval, 118 already had one among the 100 candidates. At the end, 13 claims still had no annotated paper in the top ten. Four had one at ranks 11–20 and three at ranks 21–100: better selection might recover those seven. The other six had no annotated paper in the pool; **no reordering of those 100 could recover them**.

**How much uncertainty?** In Run A, a paired bootstrap over claims gave 95% intervals of **+10.28 to +16.52 nDCG points** for retrieval to final and **+0.48 to +2.64** for the tournament increment. A sensitivity analysis kept claims connected by a shared credited abstract together (247 groups; largest group, four claims). The intervals widened to **+9.90 to +16.89** and **+0.39 to +2.77**, respectively. First-place hit status changed on only 11 claims during Run A’s tournament: nine gains, two losses (two-sided exact paired sign test, *p* = 0.065). The bootstrap holds responses fixed; it accounts for neither fresh provider judgments nor prior design selection. Grouping by shared paper does not capture every thematic relationship.

### What the tournament actually decided

Of 13,500 distinct pairs (27,000 directional judgments), **7,940 (58.8%)** had the same winning paper in both presentations. **504 (3.7%)** chose the same display position twice, so reversing the papers reversed the winner. The other **5,056 (37.5%)** returned `equal` or `neither` in at least one direction. The latter two categories split the points; neither was a request failure.

Of the 504 pairs that changed winning paper when the papers swapped places, **452 chose B twice; 52 chose A twice**. B was always the second passage. The benchmark alone therefore cannot tell whether JEV followed the label or the display position. Neither pattern earned a paper a win. The separate 60-pair diagnostic at the end of this report varies label and position independently.

Ties between *point totals* were also common. On **292 of 300 claims**, two or more finalists tied somewhere. On **38 of 300**, the highest total was shared, so source-grade order decided which of the tied papers finished first. This is different from abandoning the tournament and restoring the entire incoming list: that fallback occurred on **zero** claims. Reconstructing the totals and applying the tie rule recovered all 300 recorded final top tens exactly.

In Run A, a gold paper finished first on **19/38 claims with a tie for the highest point total**, versus **202/262** with an outright winner (50.0% versus 77.1%). In Run B the counts were 18/38 and 202/262. These are results for whole claims: each finalist accumulated points against nine opponents. A tie at the top need not come from a drawn head-to-head, and a lower hit rate among tied claims does not show that a different tie-break would improve it.

### What did the second orientation buy?

I recomputed each tournament using either saved orientation alone. For each pair, forward places the paper with the lower hashed candidate ID first; reverse swaps the papers. This defines the two orientations, not which request was sent first. A single valid A/B choice awards two points to the selected paper; `equal` or `neither` still splits the points. The finalist lists and source-grade tie-break were unchanged. No requests were sent.

Table: Offline comparison using both runs’ votes. All variants have 287 Hit@10 in each run.

| Rule | A: nDCG@10 | A: Hit@1 / Hit@5 | B: nDCG@10 | B: Hit@1 / Hit@5 |
|:------------------------|------:|:----------|------:|:----------|
| Source-grade order only | 82.25 | 214 / 265 | 81.58 | 208 / 265 |
| Forward votes only | 83.41 | 218 / 272 | 83.05 | 216 / 270 |
| Reverse votes only | 83.20 | 214 / 273 | 83.02 | 214 / 273 |
| Both orientations | **83.77** | **221** / 270 | **83.51** | **220** / 268 |

Using both directions led on nDCG@10 and Hit@1 in both runs; either single direction did better on Hit@5. This is a retrospective comparison on the same saved judgments. It does not establish that a live single-orientation runner would return the same judgments under different batching or that it would save exactly half the cost.

### Cost of coverage and order

Table: Metered JEV input and request-start spans in the 83.77 run. Output tokens were uncharged.

| Stage | Requests | Input tokens (M) | Cost (US$) | Dispatch span |
|:------------------------|-------:|------:|-----:|:-----------|
| Full-abstract scoring | 1,899 | 17.37 | 0.730 | 5 min 52 s |
| Source grading | 601 | 4.10 | 0.172 | 1 min 30 s |
| Top-ten pairwise ordering | 3,382 | 30.97 | 1.301 | 10 min 34 s |

Total: **5,882 requests, 52.44 million input tokens and US$2.203** at US$0.042 per million input tokens, with no retries or fallbacks. Live ranking took 18 min 05 s; full MTEB evaluation took 21 min 32 s. Dividing by 300 gives **US$0.00734 per claim**, 3.62 seconds of ranking time or 4.31 seconds end to end. These are amortized batch figures, not the latency of an individual search. The dispatch spans exclude time to finish the last response. Cost excludes local compute and earlier experiments.

For comparison, Run B used **5,892 requests, 52.48 million input tokens and US$2.204** at the same metering rate. Live ranking took 18 min 04 s and MTEB evaluation 21 min 56 s; there were no retries or fallbacks. These figures exclude the later diagnostic.

Source grading was the cheapest stage (8% of spend). It changed top-ten membership on 107 claims (178 entries replaced) and raised Hit@10 from 285 to 287. Skipping it is mainly a question of **simplicity**: would the same tournament work as well on the full-abstract top ten? That comparison has not been run here. The tournament itself accounted for **59% of spend**. Stopping before it would have cost about US$0.90 and retained all 287 top-ten hits, but with 214 rather than 221 first-place hits.

## Two claims behind the counts

The retrieval judgments credit **339 claim–abstract pairs for 300 claims** (1.13 per claim); 277 claims have just one credited paper. A paper outside the credited citations earns no score even if it bears on the claim. Absence from those judgments does not establish irrelevance, and a plausible reading does not establish a missing annotation. I chose these two examples after scoring. Neither changes the benchmark judgments.

**873: What would refute “solely”?** The claim attributes obesity solely to environmental factors; five papers are credited citations and all five have separate SciFact refutation annotations. The paper ranked first before the tournament, *Obesity as a medical problem* (ID 4345757), described genetic susceptibility alongside environmental changes. The [adoption study](https://doi.org/10.1056/NEJM198601233140401) the tournament promoted (ID 29025270) offered a more discriminating comparison: among 540 adult Danish adoptees, weight class was associated with the body-mass index of biological parents but not adoptive parents. That bears directly on *solely* without implying the environment has no influence. The paper moved from **12th to 3rd, stayed 3rd, then finished 1st**. Full-abstract scoring put it within reach; pairwise ordering determined which study the reader saw first.

**415: Is Alzheimer disease the same endpoint as dementia?** The claim concerns dementia risk among female carriers of the APOE $\varepsilon 4$ allele. Its only credited citation, the [Rotterdam cohort paper](https://pubmed.ncbi.nlm.nih.gov/11255424/) (ID 6309659), carries a separate SciFact support annotation. It rose from **7th to 1st**, stayed first after grading, then **finished 2nd**. It measured incident dementia in postmenopausal women and reported an association with reproductive period most pronounced in $\varepsilon 4$ carriers. That is narrower than a general comparison of carriers with noncarriers. The winning [APOE meta-analysis](https://pubmed.ncbi.nlm.nih.gov/9343467/) (ID 51386222) examined genotype, age, and sex, but specifically for Alzheimer disease, not dementia of any cause. The winner was plausibly useful and still cost a first-place hit under the benchmark. Calling that result a missing relevance judgment would go beyond the evidence.

The useful diagnostic is specific: **what contrast did the authors measure, in whom, and for which outcome?** Earlier blinded audits examined uncredited winners under earlier rankings; I do not transfer their judgments to this run without matching the claim and both paper IDs. These two readings illustrate what to check, not how many uncredited winners provide direct evidence.

## Which result is which?

Table: Run ledger for the records compared here (December 2026; scores are nDCG@10; hits at 1 / 5 / 10). Cached *judgments* and MTEB’s *result cache* serve different purposes. Only B in this ledger is a live full-retrieval run with an original MTEB result-cache settings file. The ledger covers the reported comparison, not every exploratory test used to develop the recipe.

| Date | Record and candidate source | Score | Hits | Purpose |
|:-------|:--------------------------|------:|:-----------------|:----------------------|
| Dec 8 | Frozen 100; fresh JEV 1.13 | 83.42 | 219 / 271 / 286 | Reranking; 5,940 requests reusable for offline replay |
| Dec 9 | Corpus; pilot batching retained | 83.45 | 218 / 271 / 287 | First full retrieval with the earlier grouping |
| Dec 9 | Same run; cached repair | 83.51 | 218 / 272 / 287 | Isolate the change in grouping |
| Dec 9 | Corpus; fresh uniform A | **83.77** | 221 / 270 / 287 | Stage analysis; result cache off |
| Dec 10 | Corpus; fresh uniform B | **83.51** | 220 / 268 / 287 | Repeat with result cache on |
| Dec 10 | Frozen 100; fresh JEV 1.14 | 83.08 | 216 / 275 / 287 | Model comparison; not full retrieval |
| Dec 11 | Native BM25s + BGE pools; fresh JEV 1.13 | 83.07 | 219 / 268 / 285 | Lexical comparison; reranked saved pools |
| Dec 11 | Native BM25F + BGE pools; fresh JEV 1.13 | 83.78 | 222 / 272 / 287 | Lexical comparison; reranked saved pools |

The first three scores and A used MTEB 2.27.36. The public scorecard calls the three JEV stages full-text relevance, source-grade selection, and the top-ten tournament. Here, “full” means the whole abstract, not the article. The public keyless replay verifies **83.42** from saved judgments; the [maintainer classified that run as reranking](https://github.com/embeddings-benchmark/mteb/discussions/6150), not directly comparable with full retrieval. **83.45 was a different execution**, using the corpus and an earlier loader (Evidence Desk base `cb6ef9c` plus its archived patch). The *repair* reused that execution except for 122 new pairwise requests needed to remove the 20-claim batching exception. It was not a fresh run. Its rounded 83.51 is not Run B’s 83.51.

Both A and B used recipe `jev113-uniform-v2`. A was executed from a frozen source snapshot, subsequently referenced at [Evidence Desk `7083d7c`](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/tree/7083d7cd2c71a22d855e87e4a7ef2e90e71aa3c6). It is the stage-analysis run because it was the first fresh execution of the uniform rule. MTEB returned 0.83768 but did not write `run_settings.jsonl` with its result cache disabled. At the maintainer’s request, B used the published 0.1.0 wheel with registration revision [`c948109`](https://github.com/embeddings-benchmark/mteb/commit/c948109bf43d3e09494005d6b8462ca53bf005bb) and MTEB 2.28.4. Its native result was 0.83512 with original run settings. Neither score came from the subsequent Python port.

### What varied on a repeat run?

Table: Run B compared with A. Each count distinguishes a difference in the ranked list from a difference in the evaluator’s credited citations.

| Stage | What stayed fixed | What changed |
|:----------------|:---------------------------------|:---------------------------------|
| Hybrid retrieval | All 300 ordered pools of 100 | No change in rank or score |
| Full-abstract scoring | All 1,899 request hashes; the same 329 credited pairs inside the top 20 | 6,372/30,000 scores (21.2%); top-20 membership on 241 claims |
| Source grading | Same rubric and top-20 depth | Claim 820 gained a top-ten hit; 914 lost one. The tournament could not reverse either membership change. |
| Tournament | Same two-order rule; 287 top-ten hits in each run | 260/300 ordered top tens differed (86.7%). Compared with Run A’s final ranking, Run B’s final ranking gained four first-place hits and lost five (221 to 220). |

Of the 260 ordered top tens that differed, **161 changed membership** and **99 reordered the same ten**. Only **15** put a different paper first: four gained a first-place hit, five lost one, and six exchanged one uncredited paper for another. Only 23 claims changed nDCG@10: nine gained and fourteen lost. The gains contributed +0.715 points to the 300-claim average and the losses −0.971, a net **−0.256**. Even among the 277 claims with unchanged nDCG, 153 had different finalists and 84 saw the same finalists reordered. The metric rewards placement of credited citations, not agreement on what a reader sees.

Identical full-abstract payloads yielded different returned values; that is direct evidence of variation at the provider interface. It does not identify a cause inside JEV. Later stages sometimes saw different candidates, so their changes cannot all be attributed to identical-input variation. Two executions are not enough to estimate the long-run distribution of scores. Across the 23 affected claims, gold’s rank first differed in full-abstract scoring on 11, grading on one and the final order on 11. The appendix distinguishes that first difference from what determined the final rank.

### A separate model-version check

In one separate local experiment, JEV 1.14 scored the same 300 frozen pools through all three ranking stages. It scored **83.08 versus 83.51** for the 1.13 native-cache control (paired difference −0.43 points; 95% interval −1.63 to +0.66). The observed Hit@1/5/10 counts were 216/275/287 and 220/268/287. These are one run per version, not a demonstrated model-level trade-off. This saved-pool experiment was not a new end-to-end retrieval run or a submission.

### What would qualify for a listing?

In [discussion #6150](https://github.com/embeddings-benchmark/mteb/discussions/6150), a maintainer confirmed eligibility with SciFact declared in `training_datasets` and prior test-set use disclosed. That is eligibility, not acceptance of a score. The [registration review](https://github.com/embeddings-benchmark/mteb/pull/6213) requested a Python implementation in MTEB: a reusable hybrid retriever, JEV as a cross-encoder, repeated searches on general text corpora, and results through the requested depth. As checked December 11 (Pacific), the PR was open with changes requested. Revision [`a013097`](https://github.com/embeddings-benchmark/mteb/commit/a013097df02417e2623bc6baf3a8f24277a1b913) ports BM25F to Python and uses MTEB’s hybrid search. The [follow-up review](https://github.com/embeddings-benchmark/mteb/pull/6213#discussion_r4884221101) and a [companion comment](https://github.com/embeddings-benchmark/mteb/pull/6213#discussion_r4884160064) ask about existing BM25 and a two-stage reporting path; the eventual implementation is not settled. The two-stage path under discussion also depends on [MTEB issue #5648](https://github.com/embeddings-benchmark/mteb/issues/5648).

The first check compared **candidate retrieval**, before any JEV scoring. Against the historical top 100 per search path, all 300 lexical lists matched in order. None of the 300 dense lists or fused lists matched, even as unordered sets. The fused pools shared 92.74 of 100 papers per claim on average. Within the port, all 300 rebuilt fused lists matched its *own* locked reference. Those are different parity checks.

| First-stage result | Retrieval nDCG@10 | Hit@100 | MTEB Recall@100 |
|:--------------------|---------:|:------------------|---------:|
| Historical BM25F + BGE | 70.42 | 294/300 (98.0%) | 0.97833 |
| Native BM25F + BGE under review | 70.51 | 292/300 (97.3%) | 0.97167 |

Hit@100 counts claims with *any* credited paper; Recall@100 averages the fraction of each claim’s credited citations recovered. The port lost coverage on claims 1110 and 1213. Its mock rehearsal returned 1,000 scores per claim; the top-100 recall is meaningful because reranking does not change membership at 100. Mock judgments are not evidence of ranking quality. **Reporting rule:** for a retrieval submission, report the first completed live, cache-enabled run of the approved merged implementation, whatever it scores. Preserve its native settings; do not substitute an older, higher score.

### When does the choice of lexical retriever matter?

The reviewer asked whether MTEB’s existing BM25 could replace BM25F. I rebuilt the pools for all 300 claims twice. One hybrid used stock `mteb/baseline-bm25s`, which searches the title and abstract as one text; the other used the Python BM25F retriever, which weights fields separately. The dense input was identical: both hybrids reused the same frozen native BGE-small-en-v1.5 top-100 ordering for each claim. Equal-weight reciprocal-rank fusion ($k=60$) combined each lexical ranking with that dense list. The resulting 100-paper pools shared 84.89 papers per claim on average. I saved **each hybrid’s own pools**, then ran the same three JEV 1.13 stages with fresh judgments on each. The claims and recipe were matched; the candidate lists and provider responses were not held identical. This is a comparison on the previously inspected split, not another end-to-end MTEB run.

Table: Two native hybrids before and after JEV. nDCG@10 is on a 0–100 scale. Hits are claims out of 300 with at least one credited paper at ranks 1 / 5 / 10 / 100.

| Stage | BM25s nDCG | BM25F nDCG | BM25s hits | BM25F hits |
|:---------------------|------:|------:|:----------------------|:----------------------|
| Hybrid retrieval | 72.38 | 70.51 | 179 / 235 / 260 / 290 | 175 / 236 / 253 / 292 |
| Full-abstract scoring | 80.96 | 80.83 | 210 / 262 / 282 / 290 | 208 / 262 / 283 / 292 |
| Source grading | 81.67 | 81.86 | 212 / 265 / 285 / 290 | 211 / 265 / 287 / 292 |
| Top-ten tournament | **83.07** | **83.78** | 219 / 268 / 285 / 290 | 222 / 272 / 287 / 292 |

**The cutoff changes the answer.** Before JEV, BM25s put a credited paper in the first ten for seven more claims (260 versus 253). But JEV reads 100, not ten. At that depth BM25F covered two claims that BM25s missed, and no claim was covered only by BM25s. On **1175**, BM25F found the credited paper at rank 99; scoring moved it to third, grading to second, and the tournament to first. On **913**, BM25F found the credited paper at seventh; scoring moved it to twelfth, where it stayed. Both extra candidates mattered for coverage, but only 1175 earned final top-ten credit. Its first-place finish contributed **0.3333 of the 0.7085 points** separating the final means across 300 claims.

BM25F finished ahead by **0.71 nDCG@10 points**. It did not win on more claims: 13 favored BM25F, 14 favored BM25s, and 273 tied. The paired 95% bootstrap interval for BM25F minus BM25s was **−0.09 to +1.72 points**, conditional on the recorded judgments. Coverage accounts for an identifiable part of the difference; the remaining differences do not isolate an effect of field weighting or show that JEV scored shared papers better. **83.78** is the BM25F saved-pool result, not a replacement for **83.77** (fresh pre-port Run A) or **83.51** (cache-enabled pre-port Run B). The [public comparison and registration question](https://github.com/embeddings-benchmark/mteb/pull/6213#discussion_r4892821357) are the author’s report to the reviewer, not a maintainer endorsement or leaderboard listing.

### Is that competitive with the leaderboard?

In the December 10, 2026 [MTEB SciFact snapshot](https://leaderboard.mteb.org/tasks/SciFact), first place was 87.28 and tenth was 80.37. Both pre-port scores fall between the seventh (84.27) and eighth (82.84) entries. Among the six top-ten rows with the SciFact training-disclosure flag set, four scores were higher and two lower. This compares disclosure categories, not identical training conditions. Neither comparison is an awarded rank or a prediction for the port.

The local hybrid retriever started at 70.42; [MTEB’s score rows](https://mteb-leaderboard-backend.hf.space/v1/tasks/SciFact/scores) list E5-Mistral-7B-Instruct at 76.42. The starting point leaves headroom. In a *different* evaluation, [BAAI](https://huggingface.co/BAAI/bge-reranker-v2.5-gemma2-lightweight#evaluation) reports 76.26 for its first stage and 80.98 with its lightweight Gemma2 reranker at full compute. BAAI did not use our candidate lists. Those numbers give context, not a head-to-head win for JEV.

## Conclusion and the next experiment

Finding a credited paper and putting it first were different retrieval problems. Six claims had no credited paper in the candidate pool. For the other seven top-ten misses, a credited paper was already available but ranked below the ten. Run A’s tournament could move a finalist, not admit a new one. It added seven net first-place hits at about US$1.30 without changing which claims had a Hit@10. Scoring either orientation alone delivered more top-five hits, but fewer first-place hits and a lower nDCG@10 in both runs. The choice depends on how many results readers will examine.

For research beyond the submission run, my first comparison would be a **dedicated, locally runnable cross-encoder on the identical 300 × 100 candidate pools**. Pin the model, input format, truncation and tie rules before scoring; keep relevance labels out of inference and lock both rankings before evaluation. Compare paired nDCG@10, first-place gains *and losses*, runtime and cost. This holds discovery fixed and tests whether JEV’s extra stages buy anything over a simpler reranker. The native lexical comparison changed discovery and reranked each saved pool; it does not answer that fixed-pool cross-encoder question. Neither that cross-encoder test nor a fresh cache-enabled MTEB evaluation of an approved native implementation is reported here. The same inspected split limits what either comparison can establish. To assess transfer, freeze the recipe and evaluate on a separate set not used to choose prompts, ranking rules, or thresholds.

**Disclosures.** I am not affiliated with TypeSafe. I used Codex to assist with benchmark tooling, checking the saved records, and drafting this report. The cost figures are metered API usage, not evidence of who funded the work or whether credits were applied.

## Reproduction notes

- **Corpus and fusion in historical Runs A and B.** Use [the pinned SciFact revision](https://huggingface.co/datasets/mteb/scifact/tree/d56462d0e63a25450459c4f213e49ffdb866f7f9). BM25F uses $k_1=1.2$, field weights 1.00 / 0.35 / 0.45 for body / title / local heading, and length normalization 0.75 / 0.35 / 0.30. The heading also contains the title. BGE scores each document by its best window (448 tokens, stride 384). Fuse up to 100 per path using $\sum 1/(60+r)$ over the lists in which the document appears, with ranks starting at one. Exact ties retain first appearance, lexical list first.
- **Judgments and fallbacks.** The serialized text retains the title twice (label and section heading). Full-abstract scoring uses JEV’s `noul`; source grading uses the most probable category rather than the expected grade, choosing the lower grade when probabilities tie. A missing directional choice or one inconsistent with the highest reported probability restores the incoming top ten for that query. This differs from a valid draw. The runner capped a request at 45,000 serialized bytes and 20 questions. See the [frozen prompts and criteria](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/blob/7083d7cd2c71a22d855e87e4a7ef2e90e71aa3c6/benchmarks/mteb_rehearsal/scifact300/recipe.json#L26-L61).
- **Evaluation.** Score locked rankings against unchanged binary judgments. The claim-level stage intervals use 10,000 paired bootstrap samples (seed 20261210). The sensitivity analysis resamples 247 connected groups with replacement, preserving all claims sharing any credited paper, directly or transitively. Each replicate divides the sum of paired differences by its sampled claim count. Both report percentile intervals. The sign test uses the 11 discordant first-place outcomes in A. These calculations use recorded judgments, not new provider calls or revised labels.
- **Native lexical comparison.** Hybrid code: revision `a013097` linked above. Both native arms used the frozen top-100 dense order from BGE revision `5c38ec7c405ec4b44b94cc5a9bb96e735b38267a`; lexical and dense ranks each received weight 0.5 in RRF ($k=60$). Each saved pool was reranked once with `jev-1.13.0`; offline replay matched all 300 rankings in each arm (5,827 BM25s and 5,856 BM25F request hashes). The final interval resamples the 300 paired claim differences 10,000 times (seed 20261211). It does not resample JEV responses. No provider was called to prepare this manuscript revision.
- **Verify results without a key.** The [current public archive](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/releases/tag/scifact-review-v1) verifies **83.42**, not Run A or B. The stage and vote analysis in this report uses separate retained records. To audit A and B offline, use their locked rankings, candidate IDs, and directional vote records; score against the pinned test judgments and recompute totals with the incoming tie order. A public, checksummed bundle and verification command for A and B are not part of this draft. A fresh run requires provider access and can produce a different ranking.
- **Locked ranking fingerprints (SHA-256):**

  ```text
  A  2268dff90f3ffb8e06b59b2c740c54c050dfd81dd7e96f43de6be67065859de5
  B  2b9469fec555a71c3fab28f4cf1233bff930bf913f0347797c13a16f4f30a06d
  ```

- **Leaderboard snapshot.** The accompanying file `MTEB-SciFact-scores-2026-12-10.json` preserves the public API response: SciFact, default subset, test split, all 274 listed rows, ranked by nDCG@10.

## Appendix: the 23 claims with changed nDCG@10

Each rank pair reads **83.77 run / 83.51 run**; smaller is better. “Abstract,” “Grade,” and “Final” give the tracked gold paper’s rank after each stage. In multi-gold claims 452, 971, and 1132, only the paper responsible for the final nDCG difference is shown. “First gold-rank difference” names the first stage at which the tracked paper occupied different ranks. The last column explains its final placement from the recorded points, incoming order, or qualification for the tournament. It does not infer why JEV returned a particular judgment.

**† Different finalists.** On the eight marked claims, the two runs did not select the same ten papers. Each finalist faced nine opponents, but not necessarily the same nine. A change in point totals on these rows does not isolate a changed vote against identical opponents.

**Following gold through the rankings.** At the top-20 boundary, 416 claim–paper pairs entered and 416 left. Of the 832 crossings, 226 retained their own score, 593 changed by 0.01 or 0.02, and 13 by more. None involved gold. A crossing paper reached the final ten on 34 claims; all gold positions in those final tens were unchanged. This finding is about the top-20 cutoff, not the 10/11 boundary.

**Ties preserved earlier choices; they did not introduce a random choice.** On claims 314, 527, 744, and 859, the two contenders for first tied on tournament points in *both* runs. What changed was the order inherited by the tie-break. On claim 744, for example, gold stayed at 0.96 while its rival rose from 0.95 to 0.96. Retrieval order broke the relevance tie in the rival’s favor, and source grading preserved that order. Either paper could still have won the tournament outright. Because they finished tied on 17 points, the incoming order decided which paper ranked first.

**Claim 415: a loss within Run A, a gain between runs.** This is the Rotterdam cohort study highlighted in *Two claims behind the counts*. In Run A it entered the tournament first and finished second behind the APOE meta-analysis: one of the two within-run losses. In Run B the same ten papers competed, and the request hashes matched for both presentations of this head-to-head. One answer changed. The meta-analysis had won in both orders in Run A; in Run B, JEV chose B both times, splitting the points between the papers. An 18–16 lead for the meta-analysis became a 17–17 tie. Source-grade order put the cohort study first, making this one of Run B’s four gains relative to Run A’s final ranking.

Across all 6,332 pairs with matching request hashes for both presentations, 214 changed point allocation. All 214 switched between a win and a draw; none switched directly from a consistent win for one paper to a consistent win for the other. The records show which votes changed, not why the model changed them.

On claim 421, gold ranked third after both scoring and grading in both runs. A rival, however, moved from ahead of gold to behind it. Both papers earned nine tournament points in both runs. The tie-break therefore placed gold fourth in one run and third in the other: the first difference in gold’s rank appeared in the final order, although neither paper’s point total changed.

Only two claims changed top-ten hit status. Claim 820 gained a hit when gold’s source grade rose from 0 to 1, taking it from rank 19 into the tournament and ultimately to ninth. Claim 914 lost a hit even though gold’s relevance score *rose*, from 0.21 to 0.22: a same-grade rival rose from 0.20 to 0.25. Gold’s first rank difference, 11th versus 12th after full-abstract scoring, earned no nDCG@10 credit in either run. Source grading made that difference consequential: tenth versus eleventh. Gold moved from tenth to third in the first tournament; in the second run, it was not a finalist and stayed eleventh. Hit@10 therefore remained 287, but gaining a ninth-place paper did not offset losing a third-place paper in nDCG.

Table: First gold-rank difference and observed final ordering, by claim. A dagger marks a change in finalist membership.

| Claim | Abstract | Grade | Final | First gold-rank difference | Observed reason for final rank difference |
|----:|:------:|:----:|:----:|:-----------|:------------------------------------------|
| **Gains** | | | | | |
| 128† | 7/7 | 6/6 | 2/1 | Final | Gold held 11 points; its rival fell from 11 to 10. |
| 415 | 1/1 | 1/1 | 2/1 | Final | A 16–18 loss became a 17–17 tie favoring gold. |
| 421 | 3/3 | 3/3 | 4/3 | Final | Both held 9 points. The rival’s earlier move behind gold broke the tie in gold’s favor. |
| 452 | 10/8 | 10/8 | 7/6 | Abstract | The second gold overtook a rival on points; the first stayed first. |
| 527 | 2/1 | 2/1 | 2/1 | Abstract | Gold passed the rival’s 0.46; both held 17 points. |
| 691 | 5/4 | 5/4 | 4/1 | Abstract | Gold rose from 14 to 17 points against the same finalists. |
| 820† | 19/19 | 19/10 | 19/9 | Grade | The higher grade admitted gold to the tournament. |
| 1132 | 6/5 | 6/5 | 8/7 | Abstract | Gold rose from 5 to 6 points; the other gold finished sixth both times. |
| 1362† | 7/7 | 6/6 | 6/4 | Final | Gold rose from 9 to 10 points, clearing two rivals on 9. |
| **Losses** | | | | | |
| 1† | 3/4 | 6/3 | 6/7 | Abstract | A better grade put gold ahead earlier; 8 points ranked lower in the changed field. |
| 268 | 8/7 | 8/7 | 8/9 | Abstract | Gold held 4 points; a rival rose from 4 to 5. |
| 314 | 1/2 | 1/2 | 1/2 | Abstract | Gold fell to its rival’s 0.88; a 16–16 tie preserved the new order. |
| 513† | 3/3 | 4/4 | 3/4 | Final | A 13–13 tie became a 12–14 loss. |
| 517† | 6/15 | 6/10 | 4/6 | Abstract | Gold fell from 0.05 to 0.04; grading partly recovered it, but two finalists tied it on 9 and ranked ahead. |
| 744 | 1/2 | 1/2 | 1/2 | Abstract | A rival rose to gold’s 0.96; both finished on 17. |
| 852 | 6/6 | 6/6 | 4/5 | Final | Gold’s 12–11 lead became an 11–11 tie favoring its rival. |
| 859 | 1/2 | 1/2 | 1/2 | Abstract | A rival rose to gold’s 0.92; both finished on 17. |
| 914† | 11/12 | 10/11 | 3/11 | Abstract | Grading put gold tenth versus eleventh. Only the first run admitted it; its votes there lifted it to third. |
| 971 | 4/4 | 4/4 | 2/3 | Final | A 16–14 lead became a 15–15 tie; three other gold ranks held. |
| 1278 | 2/2 | 2/2 | 1/3 | Final | Gold fell to 14 points, behind a rival on 15 and a rival tied at 14. |
| 1319 | 1/1 | 1/1 | 1/2 | Final | A 16–16 tie favoring gold became a 15–17 loss. |
| 1363 | 12/12 | 10/10 | 5/6 | Final | A rival rose from 8 to gold’s 9 and won the tie-break. |
| 1395† | 2/2 | 2/2 | 2/3 | Final | Gold’s 11–10 lead became a 10–11 loss in a changed field. |

\newpage

## Separate diagnostic: Did JEV follow B or the second paper?

**Setup.** In the 83.77 tournament, B was always second. Of 34 original claims with all three pair types, I tested 20. Each supplied a B/B pair, an A/A pair, and a control where the same paper had won twice. I retained claim 415 as a post-hoc example rather than a randomly drawn case. I selected the remaining claims and pairs by fixed hash within the historical vote groups, without using gold labels.

**The test.** Put paper X first with label A and paper Y second with label B. Keep the papers in place and switch their labels. **Choosing B now selects X; choosing the second paper still selects Y.** I tested both labelings with X first and both with Y first: 240 votes, with presentation order balanced across rounds. A pair counted as following a label, position, or paper only if all four votes fit.

Table: Four votes on each original pair. “Mixed” means that no single label, display position, or paper explains all four votes; it does not mean JEV returned a draw. No pair drew all four times.

| Original group | Always A | Always B | Always first | Always second | Same paper | Mixed |
|:------------------|---:|---:|---:|---:|---:|---:|
| B/B | 0 | 5 | 0 | 4 | 1 | 10 |
| A/A | 0 | 3 | 6 | 0 | 2 | 9 |
| Same-paper controls | 0 | 0 | 0 | 0 | 19 | 1 |
| **All 60** | **0** | **8** | **6** | **4** | **22** | **20** |

In the historical B/B group, JEV picked B in **37/39 decisive votes with B second**, but only **22/39 with B first** (one “neither” in each condition). Five pairs followed B every time; four followed the second position. By contrast, **19/20 controls** kept their original winning paper. On claim 415 the APOE meta-analysis won under both labels in both positions, matching Run A rather than Run B. That does not show that either earlier run chose randomly.

The two groups answer different questions. Of the 20 controls chosen because the same paper originally won twice, 19 chose that paper all four times; one was mixed. Of the 40 pairs whose winner originally switched when the papers changed places, **3** consistently chose one paper, **18** followed a label or display position, and **19** were mixed. Thus 19 of the 20 mixed patterns came from the reversal group. Eight pairs always chose B; none always chose A. These counts describe a sample deliberately balanced by prior behavior, not the frequency of these patterns across SciFact.

I also checked *question position within a batch*, distinct from paper position within a question. Across Run A’s 3,328 multi-question requests, JEV chose B in 1,172/2,191 decisive first comparisons (53.5%) and 1,193/2,200 last comparisons (54.2%). Different pairs occupied those slots, so the difference does not isolate a batch-position effect.

**Interpretation.** These results show that both label and display position can accompany a repeated choice in this sample; they do not establish which voting rule ranks better. The comparison in the main text uses the original votes to test the ranking effect. Here the pilot used one question per request and a single ordered text block rather than the original structured passage fields in batches. It does not isolate why the original votes differed, whether mixed votes reflect equal evidence, or whether mixed votes caused any of the 38 first-place ties. Those ties were based on ten papers’ point totals.

The pilot used `jev-1.13.0` with the original relevance criteria, one comparison per request in an explicitly ordered block, no retries, and at most four starts per second. Response-option order was fixed, so “always B” cannot distinguish the letter from its place in the answer menu. None of the 240 votes contributed to a benchmark score.
