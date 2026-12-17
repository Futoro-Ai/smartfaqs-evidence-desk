---
title: "Finding the Paper Is Not Ranking It First"
subtitle: "A decision-model retrieval study on SciFact"
author: "Luigi Fischer"
date: "December 16, 2026 | Working paper 0.15"
lang: en-US
papersize: letter
geometry: [hmargin=0.85in, top=0.89in, bottom=0.83in, headheight=14pt, headsep=14pt, footskip=25pt]
linestretch: 0.98
fontsize: 11pt
colorlinks: true
urlcolor: teal
header-includes:
  - |
    \usepackage{fancyhdr,titlesec,etoolbox}
    \definecolor{desk}{HTML}{075F61}
    \definecolor{ink}{HTML}{203337}
    \setlength{\LTcapwidth}{0.94\textwidth}
    \setlength{\tabcolsep}{4.25pt}
    \setlength{\emergencystretch}{3em}
    \setlength{\parskip}{5.5pt plus 1pt minus 1pt}
    \renewcommand{\arraystretch}{1.07}
    \AtBeginEnvironment{longtable}{\small}
    \titleformat{\subsection}{\sffamily\bfseries\color{desk}\fontsize{15}{18}\selectfont}{}{0pt}{}
    \titleformat{\subsubsection}{\sffamily\bfseries\color{desk}\fontsize{12}{15}\selectfont}{}{0pt}{}
    \titlespacing*{\subsection}{0pt}{7pt}{4pt}
    \titlespacing*{\subsubsection}{0pt}{8pt}{3pt}
    \pagestyle{fancy}
    \fancyhf{}
    \fancyhead[L]{\sffamily\small\color{desk}\textbf{EVIDENCE DESK}\quad SciFact retrieval study}
    \fancyhead[R]{\sffamily\small\color{ink}Luigi Fischer}
    \fancyfoot[L]{\sffamily\footnotesize\color{ink}Working paper \enspace / \enspace 0.15}
    \fancyfoot[R]{\sffamily\small\color{desk}\thepage}
    \renewcommand{\headrulewidth}{0.4pt}
    \raggedbottom
    \widowpenalty=10000
    \clubpenalty=10000
---

## Abstract

I measured retrieval, first-place hits and repeatability on 300 SciFact claims. Two Evidence Desk runs with JEV 1.13 scored **83.77 and 83.51 nDCG@10** on identical candidate lists. The first paper changed on 15 claims and the set of ten on 161. Full-abstract scoring accounted for 11.24 of Run A's 13.35-point gain over retrieval.

Paired with the same dense retriever, two lexical retrievers agreed after reranking on the first paper for **286 claims**, but on all ten for **80**. Retaining 103 rather than 100 fused BM25s candidates gave three more claims a credited paper. In a separate seven-claim depth pilot, relevance scoring brought two recovered citations into the top ten.

Perfectly ordering the BM25s finalists would close **69.2%** of the gap to a perfect score. None of five first-place tie rules improved net Hit@1. In an offline replay, shortlist protection and lower-tie ordering raised nDCG@10 from **82.97 to 83.21**, with no change in first-place hits.

The study measures retrieval, not claim verification. The public test split informed development. None of these scores is an accepted leaderboard entry.

[Project and author’s account](https://luigifischer.me/EvidenceDesk) · [Benchmark scorecard and reviewer setup](https://evidencedesk.luigifischer.me/benchmarks) · [Implementation](https://github.com/Futoro-Ai/smartfaqs-evidence-desk)

## The Itch of Understanding

I have spent much of my life engaged in one form or another of self-reflection. Only recently did I stumble upon a term that describes a particular aspect of that habit: *metacognition*, or thinking about thinking.

Through my journey and experiences with the evolution of modern artificial intelligence, I find myself spending more and more time doing just that.

My pursuit of understanding has developed into an insatiable itch that my curiosity compels me to scratch. The trouble is that every answer seems to give rise to another question, often more intriguing than the one that preceded it.

Artificial intelligence has presented me with a particularly fascinating opportunity to explore this curiosity. For much of my life, my efforts to understand the process of thinking were largely confined to examining my own thoughts, decisions, and experiences, and observing those of others. Now, I have the opportunity to design systems, influence the information they receive, observe the decisions they make, and systematically explore the circumstances under which those decisions change.

Why did the model make that decision? What information influenced it? Would it reach the same conclusion if I presented the information differently?

Perhaps more importantly, why did I expect it to reach a different conclusion in the first place?

\newpage

My work with Evidence Desk and the MTEB SciFact benchmark has provided a wealth of opportunities to explore these questions.

What began as a conversational interface for exploring documents evolved into an experiment with TypeSafe's JEV, and eventually into an optimization project with a very specific objective: to earn a place among the top ten on the SciFact retrieval leaderboard.

Along the way, something interesting happened. I became as interested in understanding why the system failed as I was in improving its score.

In one experiment, for example, I noticed that when presented with two competing papers, JEV appeared to favor the paper labeled B under certain circumstances. Was it favoring the letter B, the second position, or something about the paper itself?

I realized I had designed the experiment so that B was always presented second. In my pursuit of understanding the model's behavior, I had uncovered a limitation in my own thinking.

So I designed another experiment.

This became a recurring theme throughout the project. What initially appeared to be a model failure would sometimes reveal a limitation in the question I asked, the information I provided, the experiment I designed, or even the criteria by which I chose to measure success.

Improving the system often began with reconsidering my own reasoning.

The pursuit of a position on the leaderboard remains a goal. However, the journey toward that goal has taught me considerably more than a position on a leaderboard could ever convey.

For every question this project has answered, it has presented me with several more. And with each new discovery comes another opportunity to explore, experiment, challenge my assumptions, and reconsider what I thought I understood.

In the end, the mesmerizing itch remains. Much like Tolkien's One Ring, my curiosity has a hold on me. Whether I possess it or it possesses me is yet another question worthy of exploration.

*My precious.*

## What SciFact measures

The question behind Evidence Desk was simple: **which source should a reader open first?** I set answer generation aside to examine that choice one paper at a time.

[Original SciFact](https://aclanthology.org/2020.emnlp-main.609/) asks for evidence sentences and a verdict on a scientific claim. I used the narrower [BEIR](https://arxiv.org/abs/2104.08663) retrieval task in [MTEB](https://aclanthology.org/2023.eacl-main.148/): search 5,183 abstracts and return document IDs in order. It does not grade a verdict, a rationale sentence, or the predicted direction of a finding.

**What counts as gold.** The 300 BEIR/MTEB test queries match the [original SciFact development claims](https://github.com/allenai/scifact#dataset) by ID and text. At the pinned revision, all 339 credited claim–abstract pairs match the original `cited_doc_ids` exactly. Only **209 of the 339** also have a separate SciFact support or refutation annotation, and **112 of the 300 claims** have neither kind of annotation. I use *gold paper* to mean a paper credited by the retrieval benchmark, not necessarily a paper independently judged to support or refute the claim. A paper outside that citation list receives no retrieval credit even if it supplies useful evidence.

\newpage
\normalsize

\small

## How Evidence Desk ranked each claim

JEV made three different questions testable through one API: *Is this abstract useful? Does it directly investigate the relationship? Which of these two papers would you read first?* It returns a numeric value, a grade distribution, or a discrete choice, respectively. I built the retrieval and ranking system around JEV; I did not train or fine-tune JEV on SciFact. I could not verify whether SciFact or its source papers appeared in JEV’s original training data. Although [JEV 1.14 was available](https://docs.typesafe.ai/models#current-models), I pinned `jev-1.13.0` rather than changing the model while comparing ranking stages.

The early experiments started from saved shortlists. Moving to full retrieval meant rebuilding each shortlist from the corpus and the claim text. A development pilot deliberately chose 20 claims by observed gold rank to compare the original and source-graded top tens. The pilot grouped their pairwise requests together to avoid scoring shared pairs twice. Its special grouping inadvertently carried over into an earlier 83.45 run. I removed that exception: in both fresh runs analyzed below, **every claim followed the same rule**. I had inspected public claims, relevance judgments, and errors when choosing prompts and stages. Keeping labels out of the final ranker does not make this an untouched or zero-shot evaluation.

### The four stages in Runs A and B

1. **Hybrid retrieval: 5,183 abstracts to 100 candidates.** BM25F searches title, heading, and abstract text. A [BGE-small-en-v1.5 encoder](https://huggingface.co/BAAI/bge-small-en-v1.5/tree/5c38ec7c405ec4b44b94cc5a9bb96e735b38267a) searches for semantic similarity, using each abstract’s best-matching window. Reciprocal-rank fusion (RRF) combines the two lists by rank, not by comparing their raw scores. Keep 100 unique abstracts.
2. **Full-abstract scoring: score all 100.** Given only the claim and one serialized abstract, JEV assigns a relevance value from 0 to 1. Support, contradiction, an exception, or a necessary part of an answer can count. Shared terminology alone is insufficient. Sort by score; ties retain retrieval order. “Full” means the complete abstract, not the full article.
3. **Source grading: reorder the top 20.** JEV grades each abstract as unrelated (0), topical but mismatched (1), useful context or partial evidence (2), or directly investigating the relationship (3). A null or contrary finding can earn 3, as can a directly relevant study design without a reported result. Sort by grade, retaining the preceding order within grades. This reordering selects the ten finalists; it does not discard the other abstracts.
4. **Top-ten pairwise ordering: compare 45 pairs twice.** Each finalist faces the other nine, once in each order. JEV can select A, B, `equal`, or `neither`. If the same paper wins both votes, it earns two points and its opponent zero. If the votes pick different papers or either valid vote is `equal` or `neither`, each paper earns one point. Rank by total points; tied totals retain source-grade order. A missing or invalid vote is not a draw: the query keeps its entire incoming top ten instead. No new paper can enter the ten.

The comparison in both orders, splitting points on disagreement, and breaking ties by the incoming order follow [Qin et al.’s PRP-Allpair procedure (§3.2)](https://aclanthology.org/2024.findings-naacl.97/), with wins worth two points and draws worth one per paper rather than 1 and 0.5. This study tests that aggregation with JEV’s structured choices and a source-graded shortlist; it does not propose a new tournament rule.

### What the reader sees

I use three measures. **Hit@k** asks whether at least one credited paper appears in the first k places. **nDCG@10** rewards earlier placement and counts all credited papers in the ten, normalized by the best possible ranking for that claim. **Agreement** compares document IDs across two rankings, irrespective of credit. A reader may see a different set of papers even when the benchmark score stays the same.

\newpage
\normalsize

## Results: finding a credited paper versus putting it first

Run A was the first fresh run with uniform batching. Run B repeated it with the MTEB result cache enabled. Scores are on a 0–100 scale. A *rival* is another finalist, not necessarily an irrelevant paper.

Table: Stage scores for the two fresh runs. Increments use unrounded scores and are relative to the preceding row. Hit counts are at ranks 1 / 5 / 10, out of 300.

| Ranking | A: nDCG | A: gain | A: hits | B: nDCG | B: gain | B: hits |
|:---------------------|------:|-----:|:---------------|------:|-----:|:---------------|
| Hybrid retrieval | 70.42 | – | 176 / 238 / 252 | 70.42 | – | 176 / 238 / 252 |
| Full-abstract scoring | 81.65 | +11.24 | 212 / 265 / 285 | 80.73 | +10.32 | 206 / 263 / 284 |
| Source grading | 82.25 | +0.60 | 214 / 265 / 287 | 81.58 | +0.85 | 208 / 265 / 287 |
| Top-ten tournament | **83.77** | +1.52 | 221 / 270 / 287 | **83.51** | +1.93 | 220 / 268 / 287 |

Full-abstract scoring produced the largest gain in both runs. This comparison does not isolate the effect of using complete instead of truncated abstracts. The 0.92-point gap after relevance scoring narrowed to 0.67 after grading and 0.26 after the tournament. Two runs cannot show that later stages generally suppress variation.

In Run A, 53 claims gained a first-place hit and eight lost one across the pipeline. In all eight losses a credited paper remained in the ten. Of 13 top-ten misses, four had a credited paper at ranks 11–20, three at 21–100, and six had none in the pool.

**How much uncertainty?** In Run A, a paired bootstrap over claims gave 95% intervals of **+10.28 to +16.52 nDCG points** for retrieval to final and **+0.48 to +2.64** for the tournament increment. A sensitivity analysis kept claims connected by a shared credited abstract together (247 groups; largest group, four claims). The intervals widened to **+9.90 to +16.89** and **+0.39 to +2.77**, respectively. First-place hit status changed on only 11 claims during Run A’s tournament: nine gains, two losses (two-sided exact paired sign test, *p* = 0.065). The bootstrap holds responses fixed; it accounts for neither fresh provider judgments nor prior design selection. Grouping by shared paper does not capture every thematic relationship.

### What the tournament actually decided

Of 13,500 distinct pairs in Run A, **7,940 (58.8%)** had the same winner in both presentations. Another **504 (3.7%)** selected the same display position twice, reversing the winning paper. The remaining **5,056 (37.5%)** returned `equal` or `neither` in at least one direction. The latter two categories split the points; neither was a request failure.

Of the 504 reversals, **452 chose B twice; 52 chose A twice**. B was always second. The 60-pair diagnostic at the end of this report varies label and position independently.

On 292 claims at least two finalists tied on total points. On 38, the highest total was shared and source-grade order decided first place. No claim fell back to the full incoming order. Reconstructing the totals and applying the tie rule reproduced all 300 final top tens.

A credited paper won **19/38** tied contests and **202/262** outright contests in A; in B the counts were 18/38 and 202/262. A tie in total points need not come from a drawn head-to-head. Later I test whether changing the tie rule helps on the native BM25s pools.

\newpage
\normalsize

## What did the second orientation buy?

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

\newpage
\normalsize

## Two claims behind the counts

The retrieval judgments credit **339 claim–abstract pairs for 300 claims** (1.13 per claim); 277 claims have just one credited paper. A paper outside the credited citations earns no score even if it bears on the claim. Absence from those judgments does not establish irrelevance, and a plausible reading does not establish a missing annotation. I chose these two examples after scoring. Neither changes the benchmark judgments.

**873: What would refute “solely”?** The claim attributes obesity solely to environmental factors; five papers are credited citations and all five have separate SciFact refutation annotations. The paper ranked first before the tournament, *Obesity as a medical problem* (ID 4345757), described genetic susceptibility alongside environmental changes. The [adoption study](https://doi.org/10.1056/NEJM198601233140401) the tournament promoted (ID 29025270) offered a more discriminating comparison: among 540 adult Danish adoptees, weight class was associated with the body-mass index of biological parents but not adoptive parents. That bears directly on *solely* without implying the environment has no influence. The paper moved from **12th to 3rd, stayed 3rd, then finished 1st**. Full-abstract scoring put it within reach; pairwise ordering determined which study the reader saw first.

**415: Is Alzheimer disease the same endpoint as dementia?** The claim concerns dementia risk among female carriers of the APOE $\varepsilon 4$ allele. Its only credited citation, the [Rotterdam cohort paper](https://pubmed.ncbi.nlm.nih.gov/11255424/) (ID 6309659), carries a separate SciFact support annotation. It rose from **7th to 1st**, stayed first after grading, then **finished 2nd**. It measured incident dementia in postmenopausal women and reported an association with reproductive period most pronounced in $\varepsilon 4$ carriers. That is narrower than a general comparison of carriers with noncarriers. The winning [APOE meta-analysis](https://pubmed.ncbi.nlm.nih.gov/9343467/) (ID 51386222) examined genotype, age, and sex, but specifically for Alzheimer disease, not dementia of any cause. The winner was plausibly useful and still cost a first-place hit under the benchmark. Calling that result a missing relevance judgment would go beyond the evidence.

The useful diagnostic is specific: **what contrast did the authors measure, in whom, and for which outcome?** Earlier blinded audits examined uncredited winners under earlier rankings; I do not transfer their judgments to this run without matching the claim and both paper IDs. These two readings illustrate what to check, not how many uncredited winners provide direct evidence.

### How did the historical scores compare?

In the December 10, 2026 [MTEB SciFact snapshot](https://leaderboard.mteb.org/tasks/SciFact), first place was 87.28 and tenth was 80.37. Both original scores fall between the seventh (84.27) and eighth (82.84) entries. Among the six top-ten rows with the SciFact training-disclosure flag set, four scores were higher and two lower. This compares disclosure categories, not identical training conditions. Neither comparison is an awarded rank or a prediction for the port.

The original hybrid retriever started at 70.42; [MTEB’s score rows](https://mteb-leaderboard-backend.hf.space/v1/tasks/SciFact/scores) list E5-Mistral-7B-Instruct at 76.42. The starting point leaves headroom. In a *different* evaluation, [BAAI](https://huggingface.co/BAAI/bge-reranker-v2.5-gemma2-lightweight#evaluation) reports 76.26 for its first stage and 80.98 with its lightweight Gemma2 reranker at full compute. BAAI did not use our candidate lists. Those numbers give context, not a head-to-head win for JEV.

\newpage
\normalsize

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
| Dec 14 | Native BM25s + BGE pools; Protected F + H replay | 83.21 | 220 / 271 / 284 | Archived judgments; not a fresh run |

The first three scores and A used MTEB 2.27.36. The public scorecard calls the three JEV stages full-text relevance, source-grade selection, and the top-ten tournament. Here, “full” means the whole abstract, not the article. The public keyless replay verifies **83.42** from saved judgments; the [maintainer classified that run as reranking](https://github.com/embeddings-benchmark/mteb/discussions/6150), not directly comparable with full retrieval. **83.45 was a different execution**, using the corpus and an earlier loader (Evidence Desk base `cb6ef9c` plus its archived patch). The *repair* reused that execution except for 122 new pairwise requests needed to remove the 20-claim batching exception. It was not a fresh run. Its rounded 83.51 is not Run B’s 83.51.

Both A and B used recipe `jev113-uniform-v2`. A was executed from a frozen source snapshot, subsequently referenced at [Evidence Desk `7083d7c`](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/tree/7083d7cd2c71a22d855e87e4a7ef2e90e71aa3c6). It is the stage-analysis run because it was the first fresh execution of the uniform rule. MTEB returned 0.83768 but did not write `run_settings.jsonl` with its result cache disabled. At the maintainer’s request, B used the published 0.1.0 wheel with registration revision [`c948109`](https://github.com/embeddings-benchmark/mteb/commit/c948109bf43d3e09494005d6b8462ca53bf005bb) and MTEB 2.28.4. Its native result was 0.83512 with original run settings. Neither score came from the subsequent Python port.

\newpage
\normalsize

## What varied on a repeat run?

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

In one separate local experiment, JEV 1.14 scored the same 300 frozen pools through all three ranking stages. It scored **83.08 versus 83.51** for the 1.13 native-cache control (paired difference −0.43 points; 95% interval −1.63 to +0.66). The observed Hit@1/5/10 counts were 216/275/287 and 220/268/287. One run per version cannot establish a model-level trade-off. This saved-pool experiment was not a new end-to-end retrieval run or a submission.

### What the comparison can establish

Two different reading lists can earn the same nDCG. I therefore track three outcomes separately: the ranks of credited papers, the identity of the first paper and the set of ten. That matters for a system that passes several abstracts to an answer generator, even though this study does not evaluate generated answers.

\newpage
\normalsize

## Moving retrieval into MTEB

In [discussion #6150](https://github.com/embeddings-benchmark/mteb/discussions/6150), a maintainer distinguished retrieval from reranking a supplied shortlist and asked me to declare SciFact in `training_datasets` and disclose prior test-set use. Eligibility to submit is separate from acceptance of a score.

The [registration review](https://github.com/embeddings-benchmark/mteb/pull/6213) called for ordinary Python components in MTEB, with repeated searches on general text corpora and results through the requested depth. I first ported BM25F and used MTEB’s hybrid search in [revision a013097](https://github.com/embeddings-benchmark/mteb/commit/a013097df02417e2623bc6baf3a8f24277a1b913). Before calling JEV, I compared that port with the original system.

### Matching one search path did not reproduce the pool

All 300 lexical top-100 lists matched the historical lists in order. None of the dense or fused lists matched, even as unordered sets. The historical encoder scored each paper by its best window; the native implementation used MTEB’s BGE wrapper. The fused pools shared 92.74 papers per claim on average. The Python port did reproduce all 300 of *its own* ordered reference pools.

Table: First-stage retrieval only, before JEV. Hit@100 counts claims with any credited paper. Recall@100 averages the fraction of each claim’s credited papers retrieved.

| Retrieval system | nDCG@10 | Hit@100 | Recall@100 |
|:--------------------------------|---------:|:-----------------|----------:|
| Original BM25F + BGE | 70.42 | 294/300 (98.0%) | 0.97833 |
| Native BM25F + BGE | 70.51 | 292/300 (97.3%) | 0.97167 |
| Native BM25s + BGE | 72.38 | 290/300 (96.7%) | 0.96500 |

The BM25F port lost coverage on claims 1110 and 1213. Its mock rehearsal returned 1,000 scores per claim. A mock checks the interface, not ranking quality.

### Why I chose BM25s for registration

The reviewer [asked about reusing BM25](https://github.com/embeddings-benchmark/mteb/pull/6213#discussion_r4884160064) and [separating the two stages](https://github.com/embeddings-benchmark/mteb/pull/6213#discussion_r4884221101). I chose the existing MTEB implementation to simplify reproduction. This was a design choice, not a requirement that every entrant use BM25s. I kept BM25F as a research comparison.

[Revision be3ffee](https://github.com/embeddings-benchmark/mteb/pull/6213/commits/be3ffee37c4fac31118cf1c41ba753446a3a46f1) proposes two independent entries: `LuigiFischer.me/EvidenceDesk-Hybrid` for retrieval and `LuigiFischer.me/EvidenceDesk-JEV` for reranking. The latter can accept another retriever’s candidates. The offline check rebuilt all 300 BM25s pools and reproduced all 30,000 reranked positions from 5,827 matching request hashes. That verifies the replay, not a fresh model response.

[Revision 22a5cb8](https://github.com/embeddings-benchmark/mteb/pull/6213/commits/22a5cb86809b5c7a2aac09a73bb31f03f8325e43) leaves the hybrid unchanged and proposes the standalone JEV revision `jev113-protected-f-h-v1`. Its relevance, source-grade, and pairwise prompts ask about the information sought rather than a scientific claim or study design. Request identifiers no longer name a dataset. Both model entries disclose prior SciFact use; I did not train or fine-tune JEV. The reranker accepts other retrievers' candidate lists and returns scores for every supplied candidate; after 100, the incoming order is preserved. I tested that interface on non-scientific inputs with mock responses, not with a live evaluation on another benchmark.

The revised adapter treats `equal` and `neither` as valid decisions. A missing, invalid or abstaining judgment stops the run rather than silently restoring the prior order. Transient request failures allow up to two retries by default, with bounded backoff and `Retry-After` handling. Those tests did not call the provider.

[PR #6213](https://github.com/embeddings-benchmark/mteb/pull/6213) remains a registration proposal, not a result submission. The proposed two-stage reporting path still needs a way to identify the exact candidate set ([issue #5648](https://github.com/embeddings-benchmark/mteb/issues/5648)). Once the implementation and route are accepted, I plan to report the first completed live run with caching enabled and its original run settings, whatever it scores.

\newpage
\normalsize

## Two lexical retrievers, two reading lists

I used the same 300 claims and the same frozen native BGE top 100 twice. BM25s searches title and abstract as one text; BM25F weights fields separately. I combined each lexical list with BGE using equal-weight reciprocal-rank fusion (RRF, $k=60$). The resulting pools shared **84.89 of 100 papers** per claim on average. I ran all three JEV 1.13 stages afresh on each saved pool. These are paired claims, not identical inputs or a new end-to-end MTEB run.

Table: Native hybrids before and after JEV. Hits count claims out of 300 at ranks 1 / 5 / 10 / 100.

| Stage | BM25s nDCG | BM25F nDCG | BM25s hits | BM25F hits |
|:---------------------|------:|------:|:----------------------|:----------------------|
| Retrieval | 72.38 | 70.51 | 179 / 235 / 260 / 290 | 175 / 236 / 253 / 292 |
| Relevance | 80.96 | 80.83 | 210 / 262 / 282 / 290 | 208 / 262 / 283 / 292 |
| Source grading | 81.67 | 81.86 | 212 / 265 / 285 / 290 | 211 / 265 / 287 / 292 |
| Tournament | **83.07** | **83.78** | 219 / 268 / 285 / 290 | 222 / 272 / 287 / 292 |

### Which papers accounted for the difference?

Before JEV, BM25s put a credited paper in the first ten for seven more claims. At 100, BM25F covered two extra claims and lost none. The two additional **final** top-ten hits were not the same two claims:

- **1175:** Only BM25F retrieved the citation. It rose from 99th to third, then second and finally first. This one claim contributed 0.3333 of the 0.7085-point final gap.
- **913:** Only BM25F retrieved the citation, at seventh. It fell to twelfth and stayed there.
- **1363:** Both retrievers placed the citation 16th. It finished twelfth with BM25s and fifth with BM25F. This difference arose after retrieval.

BM25F led by **0.71 points**, but 13 claims favored BM25F, 14 favored BM25s and 273 tied. The paired 95% bootstrap interval for BM25F minus BM25s was **−0.09 to +1.72**, conditional on the recorded judgments. Neither the field weights nor the provider’s variability can be isolated from this comparison. [The comparison reported to the reviewer](https://github.com/embeddings-benchmark/mteb/pull/6213#discussion_r4892821357) is distinct from Runs A and B.

### Agreement grew at rank one, not across the whole ten

Table: Agreement by document ID across the two hybrids. The last column ignores order.

| Stage | Same first paper | Same set of ten |
|:-----------------------------|--------------------:|----------------:|
| Hybrid retrieval | 261/300 (87.0%) | 51/300 |
| Full-abstract scoring | 278/300 (92.7%) | 82/300 |
| Source grading | 284/300 (94.7%) | 80/300 |
| Top-ten tournament | **286/300 (95.3%)** | **80/300** |

On **201 of the 273 claims with identical final nDCG**, the ten papers differed in membership. Agreement on a first recommendation is a poor description of everything a reader sees. This is an observed pattern, not proof that JEV generally stabilizes different retrievers.

\newpage
\normalsize

## How fusion can lose a paper that search found

For claim 913, BGE ranked the credited paper **56th**. BM25s did not return it in its first 100. After fusion it was **102nd**. It was available to the retriever, but the 100-paper cutoff kept it from JEV.

There are two limits here. **Search depth** is how many papers each search contributes. **Retention depth** is how many unique papers survive fusion. I varied them separately using the saved native BM25s and BGE rankings. For a paper $d$, I added $0.5/(60+r)$ for each list in which it appeared at rank $r$. A paper outside a list’s cutoff contributes nothing from that list. The two scores for a shared paper are added, not averaged over the lists that found it.

Table: Coverage before JEV. Each row applies one rule to all 300 claims. “All” retains the union after removing duplicates within each claim. The last column counts claim–paper pairs that would need scoring, not requests or tokens.

| Per search | Retained | Claims covered | Credited pairs | Papers to score |
|-----------:|:------------|----------------:|---------------:|--------------:|
| 100 | 100 | 290/300 | 328/339 | 30,000 |
| 100 | **103** | **293/300** | **331/339** | **30,900** |
| 100 | 105 | 293/300 | 331/339 | 31,500 |
| 100 | All | 293/300 | 331/339 | 50,865 |
| 200 | 100 | 290/300 | 328/339 | 30,000 |
| 200 | 105 | 290/300 | 328/339 | 31,500 |
| 200 | 200 | 294/300 | 332/339 | 60,000 |
| 200 | All | 297/300 | 336/339 | 101,438 |
| 300 | 300 | 296/300 | 335/339 | 90,000 |
| 300 | All | 298/300 | 337/339 | 151,172 |

### The same output budget, different coverage

Holding the two input lists at 100 and retaining just three more papers per claim recovered **913 and 1175 at rank 102** and **1213 at rank 103**. Keeping the entire union found no additional credited paper. The three extra slots would add 900 decisions, or 3% more than the original relevance pass. This is a count of decisions, not a measured 3% cost increase.

At an output limit of 105, extending both input lists to 200 reduced coverage from 293 to 290 claims. New overlap gave some competitors a second contribution. The three citations shifted to ranks **124, 117 and 131**, respectively. Extending an input list can reorder the existing results; extending only the output list cannot.

I found the 103 cutoff by inspecting these outcomes. It is a retrospective breakpoint, not a recommended universal depth. A fair follow-up would fix the input depths and an output budget on separate data, then count both recovered and displaced hits after reranking.

\newpage
\normalsize

## What happened when JEV saw the missing papers?

Ten claims had no credited citation in the native BM25s hybrid’s first 100. Searching to depth 200 on each path made a citation available for seven of them. Four survived a fused cutoff of 200; three were available only in the larger union. I used those **seven known opportunities** to ask what the first JEV pass would do with the newly available evidence.

For each selected claim I scored every newly admitted abstract, not just its credited paper. I reused the saved relevance judgments for the original 100. The first pilot scored 400 new abstracts; the second scored 720. I locked the combined rankings before evaluating them. The claims were selected using known misses, so this is a diagnostic, not a blind test of an expansion policy.

Table: Rank of the credited paper in each pilot. Lower is better. “Not run” means that I did not apply that stage.

| Claim | Pool | Fused rank | Relevance | Source grade rank | Tournament |
|------:|------:|----------:|----------:|-----------------:|:-----------|
| 1175 | 200 | 117 | **3** | **2** | Not run |
| 913 | 200 | 124 | 12 | 12 | Not run |
| 1213 | 200 | 131 | 66 | Not run | Not run |
| 1332 | 200 | 134 | 118 | Not run | Not run |
| 1110 | 369 | 363 | **2** | **2** | **2** |
| 560 | 324 | 250 | 44 | Not run | Not run |
| 975 | 327 | 241 | 227 | Not run | Not run |

After relevance scoring, **two of seven** credited papers reached the ten, one more reached the twenty, and four stayed outside the twenty. Only the three that reached the twenty went through source grading. I ran the tournament only on 1110.

### Two different failures at a cutoff

**Claim 1110** states that “Suboptimal nutrition is not predictive of chronic disease.” BGE ranked the credited paper 196th. It entered the 369-paper union at 363rd, six places from the bottom. JEV placed it second, and both later stages kept it there. Merely raising the fused cutoff to 200 would have left this paper out.

**Claim 913.** “PPAR-RXRs are inhibited by PPAR ligands.” The citation climbed from 124th to twelfth. JEV assigned grade 1 to 18 of the 20 papers, including the citation. Two papers received higher grades. The tie therefore spanned ranks 3 through 20, and the earlier order kept the citation twelfth. No comparison confined to the final ten could promote it.

### What this pilot does not measure

These seven cases cannot tell us how often extra candidates would displace credited papers on the other 293 claims. The pilots also mix saved and new judgments. I therefore do not add the two hits to the baseline’s 285 top-ten hits or report an expanded-system nDCG. Measuring the net change requires evaluating all claims under one fixed policy.

\newpage
\normalsize

## How much could better ordering alone recover?

The native BM25s tournament scored **83.07**. A credited paper was already first on 219 claims and appeared somewhere in the ten on 285. That leaves **66 claims with a credited finalist but an uncredited winner**. The remaining 15 claims require a different intervention: three had a citation at ranks 11–20, two at ranks 21–100 and ten had none among the 100.

To separate these problems, I held each saved candidate set fixed and used the official labels **after scoring** to place every available credited paper ahead of every uncredited one. This gives an upper bound, sometimes called an oracle. It is not a ranking method that can operate without the answers.

Table: Binary nDCG@10 on the same 300 claims. The two columns use their own native pools. Only the first row is observed performance. Each later row allows a larger set of papers from which to select and order the ten.

| Papers available to a perfect ranker | BM25s + BGE | BM25F + BGE |
|:---------------------------------------------------|---------------:|------------:|
| Observed JEV tournament | **83.07** | **83.78** |
| Existing ten finalists only | 94.79 | 95.33 |
| All 20 papers sent for grading | 95.87 | 96.20 |
| All 100 retrieved candidates | 96.54 | 97.20 |
| Entire corpus | 100.00 | 100.00 |

Table: Breakdown of the 16.93-point gap to 100 for BM25s. Shares use unrounded scores. Point differences are rounded separately.

| What would have to improve? | Additional points | Share of gap |
|:---------------------------------------------------|---------------:|------------:|
| Order the same ten finalists | 11.72 | **69.2%** |
| Admit better finalists from ranks 11–100 | 1.74 | 10.3% |
| Retrieve citations missing from the 100 | 3.46 | 20.5% |

The same calculation for BM25F assigns **71.2%** of its gap to ordering within the ten. The two hybrids share a corpus, claims, dense retriever and prompts. This agreement is a check on the accounting, not an independent replication.

### Why the ceiling is not the hit rate

For a claim with $g$ credited papers in the corpus and $m$ credited papers in a particular candidate set, the ideal score available from that set is

$$
\frac{D(m)}{D(g)}, \qquad D(n)=\sum_{r=1}^{\min(n,10)}\frac{1}{\log_2(r+1)}.
$$

I averaged the fractions over the 300 claims and multiplied by 100. If two papers are credited and only one is available, even a perfect first place earns $1/(1+1/\log_2 3)$, about 0.613, not 1. Thus the existing ten have a 94.79 ceiling despite a 95.0% hit rate. The 94.79 ceiling is not a forecast of what a reranker can achieve without the labels.

\newpage
\normalsize

## When first place is tied

In the native BM25s run, a credited paper finished first on **19 of 42** claims with a tie at the highest tournament total (45.2%), versus **200 of 258** with a sole winner (77.5%). These 42 ties belong to the native comparison, not the 38 in each historical run. The difference identifies a group with more first-place misses. It does not tell us which paper to promote.

The 42 groups contained 104 papers: 32 two-way ties, six three-way, three four-way and one ten-way. Looking at the labels after locking the rankings showed an asymmetric opportunity. In **10 cases** a different tied paper could recover first place; in **14** a change could lose it. In 13 groups no tied paper was credited, and in five every tied paper was credited.

### Five ways to break the tie

I changed only the group with the highest point total, preserving the order of the other papers and all 258 untied rankings. One rule reused JEV’s earlier relevance score. For four evidence rules, two panels of model reviewers independently read each claim and the tied abstracts. They saw opaque IDs and opposite paper orders, without ranks, gold labels, scores or each other’s assessments. These are model judgments, not human adjudications.

Table: Offline tie tests. Scores and Hit@1 are for all 300 claims. “Changed” counts new first papers, including exchanges that did not change credit. The last two columns count changes in first-place credit relative to the original order.

| Rule | nDCG@10 | Hit@1 | Changed | Gained | Lost |
|:---------------------------------|---------:|------:|--------:|------:|-----:|
| Original source-grade order | 83.0734 | 219 | 0 | 0 | 0 |
| Prior relevance score | 83.0734 | 219 | 2 | 0 | 0 |
| Exposure and outcome match | 82.7519 | 216 | 10 | 2 | 5 |
| Same finding | 82.8750 | 217 | 8 | 1 | 3 |
| Breadth of claim coverage | 82.9980 | 218 | 10 | 2 | 3 |
| Fewest unsupported assumptions | 83.1210 | 219 | 10 | 3 | 3 |

**None of the five rules improved net Hit@1.** The last rule gained three hits and lost three but added 0.0476 nDCG points. One loss, claim 452, carried less weight because it had multiple credited papers. Hit@10 remained 285 by construction.

### What if both reviewers have to agree?

In a separate sensitivity check I promoted only a unique winner chosen by both reviewers. Exposure and outcome matching gained two hits and lost one. The same-finding rule gained one and lost one. Coverage and fewest assumptions each gained one without a loss, but both recovered **the same claim, 527**. The strongest net change was one hit (83.1964 nDCG@10). That is too little evidence to replace the original rule.

I would use a tie to flag a close choice for inspection, not as a calibrated probability that the first paper is wrong. This experiment tested ordering, not whether showing that flag helps a reader.

\newpage
\normalsize

## Protecting finalists and breaking lower ties

The first-place experiments intervened after the shortlist was fixed. Here I separated two different decisions: whether to replace a finalist at the ten-paper boundary, and how to order tied papers below the leader. All three conditions use the same 300 SciFact queries and native BM25s + BGE top-100 lists, with archived JEV 1.13 judgments.

- **F alone (control).** Score passages for usefulness to the query, grade the leading 20 for directness, and take the ten highest-graded candidates. The tournament compares all 45 finalist pairs in both directions. An agreed winner earns two points; if the two presentations do not agree on a winner, each passage gets one. Ties preserve the incoming source-grade order.
- **Protected F.** Start from the relevance top ten. An outside candidate may replace a finalist only if it has a strictly higher source grade and either the challenger is direct (grade 3) or the incumbent is unrelated (grade 0). Then apply the same F tournament.
- **Protected F + H.** Leave the entire leading F tie group unchanged. Within each lower tied group, compare every pair in both presentation orders, judging which passage is more closely related to the first-ranked passage. H sees no query. It judges substantive proximity, not which paper is more correct; any remaining tie keeps the prior order.

Table: Archived-judgment replay, all 300 claims. nDCG@10 is on a 0-100 scale. Hits are counts at ranks 1 / 5 / 10 / 20 / 100.

| Ordering | nDCG@10 | Hits |
|:------------------|--------:|:-----------------------------|
| F alone | 82.9674 | 220 / 273 / 283 / 287 / 290 |
| Protected F | 83.1136 | 220 / 272 / 284 / 287 / 290 |
| Protected F + H | **83.2052** | 220 / 271 / 284 / 287 / 290 |

Protection changed six shortlists. It recovered a top-ten hit on claim 914 and lost a top-five hit on 870. H considered 468 lower tied groups across 282 claims, changing 218 lists and losing one additional top-five hit (1362). H cannot change first place or admit a new finalist. Against F alone, nine claims improved, seven worsened, and 284 were unchanged by nDCG@10. The net gain of 0.2378 points came with two fewer top-five hits and no first-place gains or losses.

These are retrospective results from a test split used in development. All 300 candidate lists matched on an independent rebuild. I locked the rankings before scoring with unchanged labels and checked the replay separately from a mock run. Some archived judgments were regrouped, so this is not a test of what JEV would return for the new batches. I did not make live requests for this verification. It supports testing the candidate in a recorded run, not a claim of generalization or a leaderboard score.

\newpage
\normalsize

## Conclusion and the next experiment

The system has to make three choices: which papers to retrieve, which ten to show, and which one to put first. Looking at only the final score hides where a choice went wrong. For claim 1110, the deciding factor was whether the ranking model saw the paper at all. For 913, it saw the paper but assigned the same evidence grade to almost the entire shortlist. For 1363, the two retrieval systems started the citation at exactly the same rank and finished on opposite sides of the cutoff.

The results also depend on what a reader needs. In Run A, the tournament cost about US$1.30 and gained seven net first-place hits. It could not add a single top-ten hit. In the native comparison, 95.3% agreement about the first paper coexisted with different sets of ten on 220 claims. A system that hands several abstracts to an answer generator should measure changes in those sets as well as changes in its first choice.

### The next controlled comparisons

1. **Ordering.** Freeze the native BM25s pools. Compare JEV with a dedicated local cross-encoder on the same 300 lists of 100. Also compare their ordering of the same ten finalists. The first comparison includes selection; the second isolates ordering. Fix model revision, input format, truncation and tie rules before scoring. Report paired nDCG@10, first-place gains and losses, runtime and cost.
2. **Discovery.** Hold the per-search depth fixed and vary the number retained after fusion. Then hold the scoring budget fixed and vary the two input depths. Count recovered and displaced hits, and meter the additional work. Include claims already answered correctly; a study of misses alone cannot measure harm.
3. **Transfer.** Choose the settings on disjoint material and freeze them before evaluating an uninspected set. Another run on these 300 claims measures repeatability, not generalization.

I have not run the proposed cross-encoder comparison. Protected F + H is the proposed revision, not a fresh cache-enabled result from the merged native implementation. I would keep F alone as the comparison and keep candidate expansion experiments separate from registration.

### How I scored the evidence tie-breaks

I split the 42 cases across three reviewers per panel (Sol 6.2 Max and Astra 6.3 Max). Each abstract received one assessment per panel. The models and presentation order varied together, so differences between panels cannot be attributed to either alone.

Reviewers scored exposure, outcome, a single finding linking them, breadth and required assumptions on 0–3 scales. For exposure and outcome, I summed each reviewer’s lower dimension score, then used the combined exposure and outcome total. For the other rules I summed the named dimension, favoring higher values except for assumptions. A contrary or null result could directly test the relationship. Remaining ties preserved incoming order. I locked all rankings before scoring against the official judgments.

**Disclosures.** I am not affiliated with TypeSafe. I used Codex to assist with benchmark tooling, checking the saved records, and drafting this report. The cost figures are metered API usage, not evidence of who funded the work or whether credits were applied.

\newpage
\normalsize

\small

## Reproduction notes

- **Corpus and fusion in historical Runs A and B.** Use [the pinned SciFact revision](https://huggingface.co/datasets/mteb/scifact/tree/d56462d0e63a25450459c4f213e49ffdb866f7f9). BM25F uses $k_1=1.2$, field weights 1.00 / 0.35 / 0.45 for body / title / local heading, and length normalization 0.75 / 0.35 / 0.30. The heading also contains the title. BGE scores each document by its best window (448 tokens, stride 384). Fuse up to 100 per path using $\sum 1/(60+r)$ over the lists in which the document appears, with ranks starting at one. Exact ties retain first appearance, lexical list first.
- **Judgments and fallbacks.** The serialized text retains the title twice (label and section heading). Full-abstract scoring uses JEV’s `noul`; source grading uses the most probable category rather than the expected grade, choosing the lower grade when probabilities tie. A missing directional choice or one inconsistent with the highest reported probability restores the incoming top ten for that query. This differs from a valid draw. The runner capped a request at 45,000 serialized bytes and 20 questions. See the [frozen prompts and criteria](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/blob/7083d7cd2c71a22d855e87e4a7ef2e90e71aa3c6/benchmarks/mteb_rehearsal/scifact300/recipe.json#L26-L61).
- **Evaluation.** Score locked rankings against unchanged binary judgments. The claim-level stage intervals use 10,000 paired bootstrap samples (seed 20261210). The sensitivity analysis resamples 247 connected groups with replacement, preserving all claims sharing any credited paper, directly or transitively. Each replicate divides the sum of paired differences by its sampled claim count. Both report percentile intervals. The sign test uses the 11 discordant first-place outcomes in A. These calculations use recorded judgments, not new provider calls or revised labels.
- **Native lexical comparison.** Revision [a013097](https://github.com/embeddings-benchmark/mteb/commit/a013097df02417e2623bc6baf3a8f24277a1b913) supplied the Python BM25F implementation. The two arms used identical frozen BGE rankings with the revision above. Each path received weight 0.5 in RRF ($k=60$). Break equal scores by descending document ID. Each saved pool was reranked once with `jev-1.13.0`. I replayed 5,827 BM25s and 5,856 BM25F request hashes; all rankings matched. The paired interval uses 10,000 claim resamples (seed 20261211), not fresh provider samples.
- **Depth audit.** Use the recorded top lists at the requested depth for the fixed-size fused pools. For the uncut 200- and 300-per-path unions I took prefixes of the full-corpus rankings. A search at a fixed depth need not return the same boundary ties as a prefix. At depth 200 the first 200 fused positions matched on 299/300 claims. The one difference, claim 768, left the citation fourth. All seven pilot pools matched the corresponding saved candidate sets.
- **Earlier registration replay.** At `be3ffee` the hybrid revision is `bm25s-bge-rrf-v1` and the reranker revision is `jev113-reranker-v1`. I verified the native BM25s revision `0_5_0`, the BGE pin, both component lists and the ordered fused pools. I used saved judgments only on an exact request-hash match. No provider was called to prepare this draft.
- **Protected F + H verification.** The hybrid stays at `bm25s-bge-rrf-v1` (BM25s `0_5_0`, pinned BGE, equal-weight RRF with $k=60$ and 100 candidates). The JEV revision is `jev113-protected-f-h-v1`; set `recipe="f"` for the control. Of 8,947 reconstructed request batches for the candidate, 8,841 matched complete archived requests. The other 106 used verified archived judgments regrouped across batches, not new provider responses. As in the earlier replay, this checks ranking reconstruction, not provider repeatability. The complete mock rehearsal tests the interface and does not supply a scored result.
- **Verification scope.** The [public archive](https://github.com/Futoro-Ai/smartfaqs-evidence-desk/releases/tag/scifact-review-v1) verifies **83.42**, not A, B or the native comparisons. Those checks require separate retained records; hashes identify files but do not supply them. A fresh run needs provider access and can return different judgments.
- **Locked ranking fingerprints (SHA-256):**

  ```text
  A  2268dff90f3ffb8e06b59b2c740c54c050dfd81dd7e96f43de6be67065859de5
  B  2b9469fec555a71c3fab28f4cf1233bff930bf913f0347797c13a16f4f30a06d
  BM25s  b1b6a525f39bbc7cdd6c1548bb49240f74df8a2907e33700397ba7b028ce3e01
  BM25F  5e744a4e1b65a98a1558fea26577cbb0c3b75a907dba841d928741f8ef7c78b0
  Ties   e958e58440c81331404ffabe0e7dde0df4be59d5439c5f1164a381fc9fe17035
  F+H lock  c092c1a9da1d4d5e3b4bde36fcf902f3854ebcaf1069ea4790c091a89495f122
  ```

- **Leaderboard snapshot.** The accompanying file `MTEB-SciFact-scores-2026-12-10.json` preserves the public API response: SciFact, default subset, test split, all 274 listed rows, ranked by nDCG@10.

\newpage
\normalsize

\small

## Appendix: the 23 claims with changed nDCG@10

Each rank pair reads **83.77 run / 83.51 run**; smaller is better. “Abstract,” “Grade,” and “Final” give the tracked gold paper’s rank after each stage. In multi-gold claims 452, 971, and 1132, only the paper responsible for the final nDCG difference is shown. “First gold-rank difference” names the first stage at which the tracked paper occupied different ranks. The last column explains its final placement from the recorded points, incoming order, or qualification for the tournament. It does not infer why JEV returned a particular judgment.

**† Different finalists.** On the eight marked claims, the two runs did not select the same ten papers. Each finalist faced nine opponents, but not necessarily the same nine. A change in point totals on these rows does not isolate a changed vote against identical opponents.

**Following gold through the rankings.** At the top-20 boundary, 416 claim–paper pairs entered and 416 left. Of the 832 crossings, 226 retained their own score, 593 changed by 0.01 or 0.02, and 13 by more. None involved gold. A crossing paper reached the final ten on 34 claims; all gold positions in those final tens were unchanged. This finding is about the top-20 cutoff, not the 10/11 boundary.

**Ties preserved earlier choices; they did not introduce a random choice.** On claims 314, 527, 744, and 859, the two contenders for first tied on tournament points in *both* runs. What changed was the order inherited by the tie-break. On claim 744, for example, gold stayed at 0.96 while its rival rose from 0.95 to 0.96. Retrieval order broke the relevance tie in the rival’s favor, and source grading preserved that order. Either paper could still have won the tournament outright. Because they finished tied on 17 points, the incoming order decided which paper ranked first.

**Claim 415: a loss within Run A, a gain between runs.** This is the Rotterdam cohort study highlighted in *Two claims behind the counts*. In Run A it entered the tournament first and finished second behind the APOE meta-analysis: one of the two within-run losses. In Run B the same ten papers competed, and the request hashes matched for both presentations of this head-to-head. One answer changed. The meta-analysis had won in both orders in Run A; in Run B, JEV chose B both times, splitting the points between the papers. An 18–16 lead for the meta-analysis became a 17–17 tie. Source-grade order put the cohort study first, making this one of Run B’s four gains relative to Run A’s final ranking.

Across all 6,332 pairs with matching request hashes for both presentations, 214 changed point allocation. All 214 switched between a win and a draw; none switched directly from a consistent win for one paper to a consistent win for the other. The records show which votes changed, not why the model changed them.

On claim 421, gold ranked third after both scoring and grading in both runs. A rival, however, moved from ahead of gold to behind it. Both papers earned nine tournament points in both runs. The tie-break therefore placed gold fourth in one run and third in the other: the first difference in gold’s rank appeared in the final order, although neither paper’s point total changed.

Only two claims changed top-ten hit status. Claim 820 gained a hit when gold’s source grade rose from 0 to 1, taking it from rank 19 into the tournament and ultimately to ninth. Claim 914 lost a hit even though gold’s relevance score *rose*, from 0.21 to 0.22: a same-grade rival rose from 0.20 to 0.25. Gold’s first rank difference, 11th versus 12th after full-abstract scoring, earned no nDCG@10 credit in either run. Source grading made that difference consequential: tenth versus eleventh. Gold moved from tenth to third in the first tournament; in the second run, it was not a finalist and stayed eleventh. Hit@10 therefore remained 287, but gaining a ninth-place paper did not offset losing a third-place paper in nDCG.

\newpage
\normalsize

### Changes between Runs A and B

Table: First gold-rank difference and observed final ordering, by claim. A dagger marks a change in finalist membership.

| Claim | Abstract | Grade | Final | First gold-rank difference | Observed reason for final rank difference |
|------:|:-------:|:-----:|:-----:|:-----------|:------------------------------------------|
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
\normalsize

\small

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
