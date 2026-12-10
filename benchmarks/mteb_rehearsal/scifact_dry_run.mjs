import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const hash = value => createHash("sha256").update(value).digest("hex");
const sha = value => hash(JSON.stringify(value));
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const pinned = (file, pin) => {
  const raw = readFileSync(file);
  assert.equal(hash(raw), pin, "Frozen input changed");
  return raw.toString("utf8");
};
const fixture = name => new URL("scifact300/" + name, import.meta.url);
const recipe = JSON.parse(pinned(fixture("recipe.json"), "f3ee4117f546d669888c50a1256189e6d8f3133bf053fe6476851ffb67891f10"));
const body = (query, questions) => ({ model: recipe.model, state: { query }, questions: Object.fromEntries(questions) });
const stages = ["full_text", "source_grade", "pairwise"];
// Hashes of the ordered per-request SHA-256 lists projected from the frozen
// historical stage manifests, ordered by numeric query ID.
const wirePins = [
  "82cb2c7b971f21b5b005f352c0d16bffc671bd9ab6a21cf780d078297d8c156e",
  "245cdd400c8da1d62a01f58ef9d5062acaa33c0c30fe5215c28ed0eaa1253204",
  "d46892298bb95c7b780fb763e19bc816703de0f415efb00a7795dbaa6c5a6006",
];
// Fixed membership of the historical pilot; fresh relevance labels are not used.
const pilot = new Set("13 36 128 269 491 540 554 800 820 821 834 870 913 914 1062 1088 1221 1279 1362 1363".split(" "));
const price = 0.042 / 1e6;
const ref = doc => "chunk:scifact-" + doc + "-sentence-0";
const sorted = (order, scores) => [...order].sort((a, b) => scores[b] - scores[a]);

function pack(units, representations) {
  const groups = [];
  let group = [];
  const fits = (rows, max) => representations.every(make => bytes(make(rows)) <= max);
  for (const unit of units) {
    assert(fits([unit], 24000), "Single judgment exceeds frozen byte limit");
    if (group.length && (group.length === 20 || !fits([...group, unit], 45000))) {
      groups.push(group);
      group = [];
    }
    group.push(unit);
  }
  if (group.length) groups.push(group);
  return groups;
}

export function prepareHistoricalQuery(id, query, row, corpus) {
  return prepareQuery(id, query, row, corpus, pilot.has(id));
}

export function* prepareQuery(id, query, row, corpus, historicalUnion = false) {
  const instructions = stage => recipe.protocol[stage].instruction;
  const criteria = stage => recipe.protocol[stage].criteria;
  const key = doc => "p_" + hash(opaqueId + ":" + ref(doc)).slice(0, 16);
  const opaqueId = "q_" + hash("source-grade-stratified-v1-20261010:query:" + id).slice(0, 16);
  const text = doc => {
    const value = corpus.get(doc);
    assert(value, "Unknown candidate");
    return value;
  };
  const full = (docs, keys) => body(query, docs.map((doc, i) => [keys[i], {
    type: "noul", instructions: { candidate_passage: text(doc), question: instructions("full_text") },
    criteria: criteria("full_text"),
  }]));
  const numbered = offset => "candidate_" + String(offset).padStart(3, "0");
  const fullGroup = (docs, globalKeys = false) => full(docs, docs.map((d, i) => numbered(globalKeys ? row.pool.indexOf(d) : i)));
  assert.equal(row.pool.length, 100);
  assert.equal(new Set(row.pool).size, 100);
  const groups = pack(row.pool, [docs => fullGroup(docs, true)]);
  const fullJobs = groups.map(docs => fullGroup(docs));
  const fullResults = yield fullJobs;
  if (!fullResults) {
    assert.equal(row.scores.length, 100);
    assert(row.scores.every(x => Number.isFinite(x) && x >= 0 && x <= 1));
  }
  // Recorded values stand in for the provider. The next stage uses that stage's output, not an archived order.
  const fullFallback = fullResults?.some(x => !x) ?? false;
  const relevance = fullResults ? Object.fromEntries(groups.flatMap((docs, g) =>
    docs.map((doc, i) => [doc, fullResults[g]?.[numbered(i)]]))) :
    Object.fromEntries(row.pool.map((doc, i) => [doc, row.scores[i]]));
  const baseline = fullFallback ? [...row.pool] : sorted(row.pool, relevance);
  const sourceBody = docs => body(query, docs.map(doc => [key(doc), {
    type: "score", instructions: { candidate_passage: text(doc), requirement: query, question: instructions("source_grade") },
    criteria: criteria("source_grade"),
  }]));
  const sourceDocs = baseline.slice(0, 20).sort((a, b) => key(a).localeCompare(key(b)));
  const sourceJobs = pack(sourceDocs, [sourceBody, docs => full(docs, docs.map(key))]).map(sourceBody);
  const sourceResults = yield sourceJobs;
  if (!sourceResults) assert.deepEqual(new Set(sourceDocs), new Set(Object.keys(row.source)));
  const sourceFallback = sourceResults?.some(x => !x) ?? false;
  const byOpaque = sourceResults ? Object.assign({}, ...sourceResults) : null;
  const grades = sourceResults ? Object.fromEntries(sourceDocs.map(doc => [doc, byOpaque[key(doc)]])) : row.source;
  const source = sourceFallback ? [...baseline] : sorted(baseline.slice(0, 20), grades).concat(baseline.slice(20));
  const shortlist = source.slice(0, 10);
  const byKey = new Map();
  for (const list of historicalUnion ? [baseline.slice(0, 10), shortlist] : [shortlist]) {
    for (const [i, doc] of list.entries()) for (const other of list.slice(i + 1)) {
      const [a, b] = key(doc) < key(other) ? [doc, other] : [other, doc];
      const pairKey = "pair_" + hash([opaqueId, key(a), key(b)].join(":")).slice(0, 16);
      byKey.set(pairKey, { a, b, pairKey });
    }
  }
  const pairs = [...byKey.values()].sort((a, b) => a.pairKey.localeCompare(b.pairKey));
  if (!historicalUnion) assert.equal(pairs.length, 45);
  const pairBody = (units, reverse) => body(query, units.map(({a, b, pairKey}) => [pairKey, {
    type: "choice", instructions: { question: instructions("pairwise"), passage_a: text(reverse ? b : a), passage_b: text(reverse ? a : b) },
    criteria: criteria("pairwise"),
  }]));
  const directions = parseInt(hash(opaqueId).slice(0, 2), 16) % 2 ? [true, false] : [false, true];
  const pairJobs = pack(pairs, directions.map(reverse => units => pairBody(units, reverse)))
    .flatMap(units => directions.map(reverse => pairBody(units, reverse)));
  const pairResults = yield pairJobs;
  const votes = !pairResults && new Map(row.pairs.map(([a, b, forward, reverse]) => [a + ":" + b, [forward, reverse]]));
  if (!pairResults) assert.equal(votes.size, 45);
  const oriented = pairResults && directions.map(reverse => Object.assign({}, ...pairResults.filter((_, i) => directions[i % 2] === reverse)));
  const points = Object.fromEntries(shortlist.map(doc => [doc, 0]));
  let fallback = false;
  let usedPairs = 0;
  for (const {a, b, pairKey} of pairs) {
    if (!shortlist.includes(a) || !shortlist.includes(b)) continue;
    const [forward, reverse] = pairResults
      ? [oriented[directions.indexOf(false)][pairKey] ?? "abstain", oriented[directions.indexOf(true)][pairKey] ?? "abstain"]
      : votes.get(a + ":" + b) ?? [];
    assert([forward, reverse].every(choice => ["A", "B", "equal", "neither", "abstain"].includes(choice)));
    usedPairs++;
    fallback ||= forward === "abstain" || reverse === "abstain";
    const winA = forward === "A" && reverse === "B", winB = forward === "B" && reverse === "A";
    points[a] += winA ? 2 : winB ? 0 : 1;
    points[b] += winB ? 2 : winA ? 0 : 1;
  }
  assert.equal(usedPairs, 45);
  const final = (fallback ? shortlist : sorted(shortlist, points)).concat(source.slice(10));
  const jobs = Object.fromEntries(stages.map((stage, i) => [stage, [fullJobs, sourceJobs, pairJobs][i].map(request => {
    const size = bytes(request);
    assert(size <= 45000 && request.model === "jev-1.13.0");
    return { sha256: sha(request), bytes: size, judgments: Object.keys(request.questions).length };
  })]));
  const orders = [baseline, source, final];
  return { jobs, digests: orders.map(sha), pairwise_fallback: fallback,
    source_fallback: sourceFallback, full_fallback: fullFallback, orders };
}

// Simulate evenly spaced starts and a rolling input-token cap. Stage estimates
// include a drain for the last response, but not setup or corpus indexing.
function schedule(tokens, latencyMs, slots = 16, cap = 90000) {
  const starts = [];
  let now = 0, first = 0, used = 0;
  for (const [i, weight] of tokens.entries()) {
    assert(weight <= cap);
    if (i) now = Math.max(now + Math.ceil(1000 / 7), i >= slots ? starts[i - slots] + latencyMs : 0);
    while (first < i && (starts[first] + 1000 <= now || used + weight > cap)) {
      now = Math.max(now, starts[first] + 1000);
      used -= tokens[first++];
    }
    used += weight;
    starts.push(now);
  }
  return (now + latencyMs) / 1000;
}

export function inputs(dataset, prepare = prepareQuery) {
const loadDataset = name => pinned(join(dataset, name), recipe.dataset.file_sha256[name]).trimEnd().split("\n").map(line => JSON.parse(line));
const corpus = new Map(loadDataset("corpus.jsonl").map(doc => [doc._id, [doc.title.trim(), doc.title.trim(), doc.text].join("\n")]));
const claims = new Map(loadDataset("queries.jsonl").map(doc => [doc._id, doc.text]));
const judgments = JSON.parse(pinned(fixture("judgments.json"), recipe.retained_input_sha256["judgments.json"]));
assert.equal(corpus.size, recipe.dataset.corpus_documents);
assert.equal(Object.keys(judgments).length, recipe.dataset.queries);
assert(Object.keys(judgments).every(id => claims.has(id)));
return Object.entries(judgments).map(([id, row]) => [id, prepare(id, claims.get(id), row, corpus)]);
}

function dryRun(dataset, output) {
const rows = Object.fromEntries(inputs(dataset, prepareHistoricalQuery).map(([id, gen]) => {
  let step;
  do step = gen.next(); while (!step.done);
  const { jobs, digests, pairwise_fallback } = step.value;
  return [id, { jobs, digests, pairwise_fallback }];
}));
const sum = values => values.reduce((a, b) => a + b, 0);
// Frozen historical arm B usage, 280-query source continuation average, and
// prior pair continuation average. These are not new metered measurements.
const average = [17372108 / 1899, 3831971 / 561, 16910568 / 1852];
const estimates = Object.fromEntries(stages.map((stage, i) => {
  const jobs = Object.values(rows).flatMap(row => row.jobs[stage]);
  assert.equal(sha(jobs.map(job => job.sha256)), wirePins[i], "Archived request packing changed: " + stage);
  const n = jobs.length;
  const size = sum(jobs.map(job => job.bytes));
  const estimated = Math.ceil(n * average[i]);
  const reservation = jobs.map(job => job.bytes + 4096);
  return [stage, { requests: n, judgments: sum(jobs.map(job => job.judgments)),
    estimated_input_tokens: estimated, estimated_usd: estimated * price,
    reserved_input_tokens: sum(reservation), reservation_usd: sum(reservation) * price,
    pacing_floor_seconds: n / 7,
    estimated_seconds: schedule(jobs.map(job => Math.ceil(estimated * job.bytes / size)), 1500),
    reservation_paced_seconds: schedule(reservation, 1500) }];
}));
assert.deepEqual(Object.values(estimates).map(x => x.judgments), [30000, 6000, 27256]);
const totals = Object.fromEntries(Object.keys(estimates.full_text).map(field => [field, sum(Object.values(estimates).map(stage => stage[field]))]));
const report = {
  mode: "frozen_reproduction_dry_run", live_reproduction: "NOT_RUN",
  candidate_source: "frozen hybrid pools; retrieval and embedding generation not rerun",
  historical_union_packing_queries: pilot.size, pairwise_judgments_used_in_ranking: 27000,
  judgments_source: "cached fixtures, not fresh provider output", queries: Object.keys(rows).length,
  model: recipe.model, max_requests_per_second: 7, max_retries: 0, simulated_inflight_limit: 16,
  simulated_input_tokens_per_second: 90000, simulated_response_ms: 1500,
  input_usd_per_million: 0.042, output_usd_per_million: 0, estimated_stages: estimates,
  exact_archived_request_hashes: totals.requests,
  totals, provider_calls: 0, billed_usd: 0, qrels_read: false, rows,
};
if (output) writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
console.log(JSON.stringify({ ...report, rows: undefined }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dataset, output, ...extra] = process.argv.slice(2);
  assert(dataset && extra.length === 0, "Usage: node scifact_dry_run.mjs /path/to/scifact [new-report.json]");
  dryRun(dataset, output);
}
