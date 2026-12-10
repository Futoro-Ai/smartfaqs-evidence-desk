import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { prepareHistoricalQuery, prepareQuery } from "./scifact_dry_run.mjs";
import { retrievePools } from "./scifact_regenerate.mjs";

const [corpusFile, queryFile, model, python, cache, output, mode, transport, ...extra] = process.argv.slice(2);
assert(corpusFile && queryFile && model && python && cache && output && extra.length === 0 &&
  (mode === "mock" ? !transport : transport && ["receipts", "live"].includes(mode)),
  "Expected corpus, queries, BGE, Python, cache, output and explicit transport");
const parse = file => {
  assert(statSync(file).size <= 64 * 1024 * 1024, "Search input exceeds 64 MiB");
  return JSON.parse(readFileSync(file));
};
const corpus = parse(corpusFile), queries = parse(queryFile);
const sha = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const nativeId = id => typeof id === "string" && /^\d+$/.test(id);
assert(Array.isArray(corpus) && corpus.length === 5183 && corpus.every(d =>
  nativeId(d._id) && typeof d.title === "string" && typeof d.text === "string" && d.text.trim()));
assert(Array.isArray(queries) && queries.length > 0 && queries.length <= 300 && queries.every(q =>
  typeof q._id === "string" && q._id.length > 0 && typeof q.text === "string" && q.text.trim().length >= 2));
const texts = new Map(corpus.map(d => {
  const title = d.title.trim() || d._id;
  return [d._id, [title, title, d.text].join("\n")];
}));
assert.equal(texts.size, corpus.length);
const claims = new Map(queries.map(q => [q._id, q.text]));
if (mode !== "receipts") {
  assert.equal(sha(corpus), "17d87479a2b9d4e91f80a14bba4f509ffe7fd57fba021b234adc7a9e958f3ea0",
    "Benchmark requires the exact public SciFact corpus");
}
if (mode === "live") {
  assert.equal(sha([...queries].sort((a, b) => Number(a._id) - Number(b._id))),
    "ddc94887a7cc2029f644e56dc530c23ae11cefaf718ab26a156dfa73f819a8dc",
    "Benchmark requires the exact public SciFact test queries");
}
const pools = retrievePools(corpus, queries, model, python, join(output, "retrieval"), cache);
const prepare = mode === "receipts" ? prepareHistoricalQuery : prepareQuery;
const queue = Object.entries(pools).map(([id, pool]) => [id, prepare(id, claims.get(id), { pool }, texts)]);
const ranked = join(output, "ranked");
if (mode === "receipts") {
  const { replayReceipts } = await import("./scifact_receipt_replay.mjs");
  const poolsSha256 = createHash("sha256").update(JSON.stringify(pools) + "\n").digest("hex");
  replayReceipts(queue, transport, ranked, { regenerated_test_pools_sha256: poolsSha256 });
} else {
  const { runRanking } = await import("./scifact_live.mjs");
  await runRanking(queue, ranked, mode === "mock" ? "fake" : "live", transport);
}
