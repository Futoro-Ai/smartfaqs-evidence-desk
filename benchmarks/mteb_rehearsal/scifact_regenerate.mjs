import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSciFactBenchmark } from "../../scripts/benchmarks/scifact-lib.mts";
import { fuseRefs } from "../../scripts/benchmarks/candidate-analysis-lib.mts";
import { rankEvidenceCatalog } from "../../src/lib/evidence/ranking.ts";
import { reportProgress } from "./scifact_progress.mjs";

const sha = value => createHash("sha256").update(value).digest("hex");
const recipe = JSON.parse(readFileSync(new URL("scifact300/recipe.json", import.meta.url)));
export function retrievePools(corpus, queries, model, python, dest, cache) {
  const out = resolve(dest);
  assert(queries.length > 0 && queries.length <= 1109);
  assert.equal(new Set(queries.map(q => q._id)).size, queries.length);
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
  const base = cache ? resolve(cache) : out;
  const inputDir = cache ? mkdtempSync(join(base, "queries-")) : out;
  const pools = Object.create(null);
  for (let start = 0; start < queries.length; start += 400) {
    const batch = queries.slice(start, start + 400);
    const input = join(inputDir, `input-${start}.json`);
    writeFileSync(input, JSON.stringify({
      schemaVersion: "smartfaqs-semantic-input.v1", documents,
      queries: batch.map(q => ({ sourceRef, text: q.text, excludedRefs: [] })),
    }), { flag: "wx", mode: 0o600 });
    const child = spawnSync(python, ["-B", worker, input, resolve(model), base], {
      env: { PATH: process.env.PATH, HOME: out, TMPDIR: out, XDG_CACHE_HOME: out, TOKENIZERS_PARALLELISM: "false",
        EVIDENCE_DESK_PROGRESS_FILE: process.env.EVIDENCE_DESK_PROGRESS_FILE },
      stdio: ["ignore", "pipe", "inherit"], maxBuffer: 16 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, "Pinned semantic worker failed");
    const { refsByQuery, indexReceipts } = JSON.parse(child.stdout);
    assert.equal(refsByQuery.length, batch.length);
    assert.equal(indexReceipts.length, 1);
    assert.equal(indexReceipts[0].documentCount, documents.length);
    if (!cache) assert.equal(indexReceipts[0].cacheHit, start > 0, "The first index must be cold");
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
      const done = start + i + 1;
      if (done % 20 === 0 && done < queries.length) reportProgress("retrieval", done);
    }
    console.log(`Regenerated ${Object.keys(pools).length} of ${queries.length} query pools`);
  }
  const bytes = JSON.stringify(pools) + "\n";
  writeFileSync(join(out, "pools.json"), bytes, { flag: "wx", mode: 0o400 });
  writeFileSync(join(out, "retrieval-lock.json"), JSON.stringify({
    queries: queries.length, documents: documents.length, pools_sha256: sha(bytes), qrels_read: false,
  }, null, 2) + "\n", { flag: "wx", mode: 0o400 });
  reportProgress("retrieval", queries.length);
  return pools;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [data, model, python, dest, ...extra] = process.argv.slice(2);
  assert(data && model && python && dest && extra.length === 0,
    "Usage: scifact_regenerate.mjs DATA BGE_MODEL_DIRECTORY PYTHON NEW_OUTPUT");
  const read = name => {
    const bytes = readFileSync(join(data, name));
    assert.equal(sha(bytes), recipe.dataset.file_sha256[name], "Unexpected dataset bytes: " + name);
    return bytes.toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));
  };
  const queries = read("queries.jsonl");
  assert.equal(queries.length, 1109);
  retrievePools(read("corpus.jsonl"), queries, model, python, dest);
}
