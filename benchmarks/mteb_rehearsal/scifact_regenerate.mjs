import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSciFactBenchmark } from "../../scripts/benchmarks/scifact-lib.mts";
import { fuseRefs } from "../../scripts/benchmarks/candidate-analysis-lib.mts";
import { rankEvidenceCatalog } from "../../src/lib/evidence/ranking.ts";

const [data, model, python, dest, ...extra] = process.argv.slice(2);
assert(data && model && python && dest && extra.length === 0,
  "Usage: scifact_regenerate.mjs DATA BGE_MODEL_DIRECTORY PYTHON NEW_OUTPUT");
const out = resolve(dest);
const sha = value => createHash("sha256").update(value).digest("hex");
const recipe = JSON.parse(readFileSync(new URL("scifact300/recipe.json", import.meta.url)));
const read = name => {
  const bytes = readFileSync(join(data, name));
  assert.equal(sha(bytes), recipe.dataset.file_sha256[name], "Unexpected dataset bytes: " + name);
  return bytes.toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));
};
const corpus = read("corpus.jsonl");
const queries = read("queries.jsonl");
assert.equal(new Set(queries.map(q => q._id)).size, 1109);
const { sections, chunks, searchIndex } = buildSciFactBenchmark(corpus.map(d => ({
  doc_id: d._id, title: d.title?.trim() || d._id, abstract: [d.text],
})), []);
const sourceRef = "source:scifact";
// Preserve the archived title/section-title/abstract layout.
const documents = chunks.map(c => ({ ref: c.ref, sourceRef, text: [c.label, ...c.sectionPath, c.content].join("\n") }));
assert.equal(documents.length, recipe.dataset.corpus_documents);

const modelPin = JSON.parse(readFileSync(new URL("semantic-model.v1.json", import.meta.url)));
assert.equal(modelPin.revision, recipe.retrieval.semantic_revision);
const worker = fileURLToPath(new URL("semantic-worker.py", import.meta.url));
mkdirSync(out, { mode: 0o700 });
const pools = {};
for (let start = 0; start < queries.length; start += 400) {
  const batch = queries.slice(start, start + 400);
  const input = join(out, `input-${start}.json`);
  writeFileSync(input, JSON.stringify({
    schemaVersion: "smartfaqs-semantic-input.v1", documents,
    queries: batch.map(q => ({ sourceRef, text: q.text, excludedRefs: [] })),
  }), { flag: "wx", mode: 0o600 });
  const child = spawnSync(python, ["-B", worker, input, resolve(model), out], {
    env: { PATH: process.env.PATH, HOME: out, TMPDIR: out, XDG_CACHE_HOME: out, TOKENIZERS_PARALLELISM: "false" },
    stdio: ["ignore", "pipe", "inherit"], maxBuffer: 16 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, "Pinned semantic worker failed");
  const { refsByQuery, indexReceipts } = JSON.parse(child.stdout);
  assert.equal(refsByQuery.length, batch.length);
  assert.equal(indexReceipts.length, 1);
  assert.equal(indexReceipts[0].documentCount, documents.length);
  assert.equal(indexReceipts[0].cacheHit, start > 0, "The first index must be cold");
  for (const [i, q] of batch.entries()) {
    const lexical = rankEvidenceCatalog(sections, chunks, {
      sourceRef, query: q.text, resultLimit: 100, candidateLimit: 2000, searchIndex, excludedChunkRefs: new Set(),
    }).results.map(x => x.chunk.ref);
    assert.equal(new Set(refsByQuery[i]).size, 100);
    const fused = fuseRefs(lexical, refsByQuery[i], 100);
    assert.equal(new Set(fused).size, 100);
    pools[q._id] = fused.map(ref => {
      const match = /^chunk:scifact-(\d+)-sentence-0$/.exec(ref);
      assert(match);
      return match[1];
    });
  }
  console.log(`Regenerated ${Object.keys(pools).length} of ${queries.length} query pools`);
}
const bytes = JSON.stringify(pools) + "\n";
writeFileSync(join(out, "pools.json"), bytes, { flag: "wx", mode: 0o400 });
writeFileSync(join(out, "retrieval-lock.json"), JSON.stringify({
  queries: queries.length, documents: documents.length, pools_sha256: sha(bytes), qrels_read: false,
}, null, 2) + "\n", { flag: "wx", mode: 0o400 });
