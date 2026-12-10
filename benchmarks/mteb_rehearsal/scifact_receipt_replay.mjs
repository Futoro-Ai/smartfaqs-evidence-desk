import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { prepareHistoricalQuery } from "./scifact_dry_run.mjs";
import { reportProgress } from "./scifact_progress.mjs";

const stages = ["full_text", "source_grade", "pairwise"];
const expected = [1899, 601, 3440];
export const scifactReceiptHashes = Object.freeze({
  "execution.json": "cce613a0bf57b1c945ada4a4b51302452d25cd6c8b9c67135216090f9ae2b82f",
  "requests.jsonl": "233de693c78808c4f01e4d4a4751c279ccbf26d93a864b56401fd4a44cbb2545",
});
const sha = value => createHash("sha256").update(value).digest("hex");
const pinned = (file, hash) => {
  const bytes = readFileSync(file);
  assert.equal(sha(bytes), hash, "Input checksum: " + file);
  return bytes;
};
const rows = bytes => bytes.toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));

function readArchive(archive) {
  const executionBytes = pinned(join(archive, "execution.json"), scifactReceiptHashes["execution.json"]);
  const execution = JSON.parse(executionBytes);
  assert.deepEqual([execution.mode, execution.status, execution.model, execution.requests, execution.settled, execution.unknown_usage, execution.retries, execution.qrels_read],
    ["live", "COMPLETE", "jev-1.13.0", 5940, 5940, 0, 0, false]);
  const receiptSha256 = scifactReceiptHashes["requests.jsonl"];
  const requestBytes = pinned(join(archive, "requests.jsonl"), receiptSha256);
  const dispatch = new Map(), settled = new Map();
  for (const r of rows(requestBytes)) {
    assert(["dispatch", "settled"].includes(r.event));
    const map = r.event === "dispatch" ? dispatch : settled;
    assert(!map.has(r.seq));
    map.set(r.seq, r);
  }
  assert.equal(dispatch.size, 5940);
  assert.equal(settled.size, 5940);
  for (let seq = 1; seq <= 5940; seq++) {
    const d = dispatch.get(seq), r = settled.get(seq);
    assert(d && r && r.status === "assessed", "Missing or unassessed receipt " + seq);
    for (const key of ["seq", "stage", "query_id", "sha256", "started_ms"]) assert.equal(r[key], d[key]);
  }
  return { execution, executionBytes, requestBytes, receiptSha256, dispatch, settled };
}

export function replayReceipts(queue, archive, output, poolHashes = {}) {
  const { execution, executionBytes, requestBytes, receiptSha256, dispatch, settled } = readArchive(archive);
  const save = (name, bytes) => writeFileSync(join(output, name), bytes, { flag: "wx", mode: 0o400 });

  function judgmentFor(seq, stage, id, body) {
    const recorded = dispatch.get(seq);
    const digest = sha(JSON.stringify(body));
    if (!recorded || recorded.stage !== stage || recorded.query_id !== id || recorded.sha256 !== digest) {
      throw new Error(`Exact request miss at sequence ${seq}, stage ${stage}, query ${id}`);
    }
    const j = settled.get(seq).judgments;
    assert.deepEqual(Object.keys(j).sort(), Object.keys(body.questions).sort());
    for (const [key, question] of Object.entries(body.questions)) {
      assert(body.model === execution.model);
      const value = j[key];
      if (question.type === "noul") assert(Number.isFinite(value) && value >= 0 && value <= 1);
      else if (question.type === "score") assert(Number.isInteger(value) && value >= 0 && value < question.criteria.length);
      else assert(question.type === "choice" && (Object.hasOwn(question.criteria, value) || value === "abstain"));
    }
    return j;
  }

  const state = queue.map(([id, gen]) => ({ id, gen, step: gen.next() }));
  const first = state[0];
  const firstBody = first.step.value[0];
  assert.throws(() => judgmentFor(1, stages[0], first.id,
    { ...firstBody, state: { query: firstBody.state.query + " " } }), /Exact request miss at sequence 1/);

  let seq = 0;
  const matched = {};
  for (const [i, stage] of stages.entries()) {
    const before = seq;
    for (const [j, q] of state.entries()) {
      assert(!q.step.done && q.step.value.length > 0);
      q.answers = q.step.value.map(body => judgmentFor(++seq, stage, q.id, body));
      if ((j + 1) % 20 === 0 && j + 1 < state.length) reportProgress(stage, seq - before);
    }
    matched[stage] = seq - before;
    assert.equal(matched[stage], expected[i]);
    for (const q of state) {
      q.step = q.gen.next(q.answers);
      delete q.answers;
    }
    console.log(JSON.stringify({ stage, exact_hash_matches: matched[stage] }));
    if (stage !== "pairwise") reportProgress(stage, matched[stage]);
  }
  assert.equal(seq, dispatch.size);
  const results = Object.fromEntries(state.map(q => {
    assert(q.step.done);
    const ranked = Object.fromEntries(Object.entries(q.step.value).filter(([key]) => key !== "jobs"));
    assert.equal(ranked.orders.length, 3);
    assert(ranked.orders.every(order => new Set(order).size === 100 && order.length === 100));
    assert(!ranked.full_fallback && !ranked.source_fallback && !ranked.pairwise_fallback);
    return [q.id, ranked];
  }));
  const locked = JSON.stringify(results) + "\n";
  assert.equal(sha(locked), execution.ranking_sha256, "Reconstructed rankings differ from the archived lock hash");
  mkdirSync(output, { mode: 0o700 });
  save("rankings-locked.json", locked);
  save("replay-lock.json", JSON.stringify({
    mode: "offline_exact_request_judgment_replay", queries: state.length,
    matched, total_matched: seq, missing: 0, unused: settled.size - seq,
    qrels_read: false, live_calls_this_replay: 0, altered_request_rejected: true,
    ...poolHashes, source_requests_sha256: receiptSha256,
    ranking_sha256: sha(locked),
  }, null, 2) + "\n");
  // Original dispatch evidence is paired with the reconstructed byte-identical rankings
  // so the existing scorer can verify both without loading the saved final rankings.
  save("execution.json", executionBytes);
  save("requests.jsonl", requestBytes);
  console.log(JSON.stringify({ locked: sha(locked), total_matched: seq }));
  reportProgress("pairwise", matched.pairwise);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dataset, regenerated, archive, output, ...extra] = process.argv.slice(2);
  assert(dataset && regenerated && archive && output && extra.length === 0,
    "Usage: scifact_receipt_replay.mjs DATA REGENERATED ORIGINAL_RUN NEW_OUTPUT");
  const docs = rows(pinned(join(dataset, "corpus.jsonl"), "dec31c8182f3d744c7d2c09423756fd1d17cbef75808db13ba01cc0aab4d1ac6"));
  const queries = rows(pinned(join(dataset, "queries.jsonl"), "8ff84a7c903f722981cd8d595c022660140c51867b27608a6d4910db86080313"));
  const poolsSha256 = "4da669e6b718ee4fb4c3c3ef59b98b6c923dcb3daa75c3c85d55b4f851d56ce9";
  const lock = JSON.parse(readFileSync(join(regenerated, "retrieval-lock.json")));
  assert.deepEqual([lock.queries, lock.documents], [1109, 5183]);
  const allPools = JSON.parse(pinned(join(regenerated, "pools.json"), lock.pools_sha256));
  const corpus = new Map(docs.map(d => [d._id, [d.title.trim(), d.title.trim(), d.text].join("\n")]));
  const claims = new Map(queries.map(q => [q._id, q.text]));
  assert.equal(corpus.size, 5183);
  assert.equal(claims.size, 1109);
  assert.deepEqual(Object.keys(allPools).sort(), [...claims.keys()].sort());
  const { dispatch } = readArchive(archive);
  // Select the test split only after verifying the independently generated pool lock.
  const ids = new Set([...dispatch.values()].map(r => r.query_id));
  assert.equal(ids.size, 300);
  const pools = Object.fromEntries([...ids].map(id => [id, allPools[id]]));
  assert.equal(sha(JSON.stringify(pools) + "\n"), poolsSha256, "Regenerated test pools differ from the archive");
  const queue = Object.entries(pools).map(([id, pool]) => [id, prepareHistoricalQuery(id, claims.get(id), { pool }, corpus)]);
  replayReceipts(queue, archive, output, {
    all_pools_sha256: lock.pools_sha256, regenerated_test_pools_sha256: poolsSha256,
  });
}
