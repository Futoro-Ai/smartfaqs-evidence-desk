import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import limits from "./scifact-live-limits.json" with { type: "json" };
import { inputs } from "./scifact_dry_run.mjs";
import { readLiveKeyFile } from "./scifact_live_key.mjs";
import { reportProgress } from "./scifact_progress.mjs";

const { model, meteredBudgetUsd: cap, requestReserveTokens: perRequest } = limits;
const price = limits.referenceInputPricePerMillionUsd / 1e6;
const tokenBudget = Math.floor(cap / price);
const stages = ["full_text", "source_grade", "pairwise"];
const sha = s => createHash("sha256").update(s).digest("hex");
const keys = (obj, names) => assert.deepEqual(Object.keys(obj).sort(), [...names].sort());
const prob = n => Number.isFinite(n) && n >= 0 && n <= 1;
const message = label => Object.assign(new Error(label), { safeCode: label });

function liveTransport(body, apiKey) {
  return new Promise((resolve, reject) => {
    // A single HTTPS POST. No redirects, retry middleware, or long-context header.
    const req = request("https://api.typesafe.ai/v1/systemone", { method: "POST",
      signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body), Authorization: "Bearer " + apiKey } }, res => {
      if (res.statusCode !== 200) {
        res.destroy();
        reject(message("http_" + res.statusCode));
        return;
      }
      let size = 0;
      const chunks = [];
      res.on("error", reject);
      res.on("aborted", () => reject(message("response_aborted")));
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 65536) {
          res.destroy();
          reject(message("response_too_large"));
        } else chunks.push(chunk);
      });
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        if (raw.includes(apiKey)) return reject(message("credential_echo"));
        try { resolve(JSON.parse(raw)); }
        catch { reject(message("invalid_json")); }
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

function usage(value) {
  try {
    keys(value.usage, ["input_tokens", "output_tokens"]);
    assert(Object.values(value.usage).every(n => Number.isSafeInteger(n) && n >= 0 && n <= perRequest));
    return value.usage;
  } catch { throw message("unknown_usage"); }
}

function decode(value, body) {
  keys(value, ["answers", "usage", "model"]);
  if (value.model !== model) throw message("model_mismatch");
  keys(value.answers, Object.keys(body.questions));
  return Object.fromEntries(Object.entries(body.questions).map(([k, q]) => {
    const a = value.answers[k];
    assert.equal(a.type, q.type);
    if (q.type === "noul") {
      keys(a, ["type", "noul"]);
      assert(prob(a.noul));
      return [k, a.noul];
    }
    const score = q.type === "score";
    keys(a, score ? ["type", "confidence", "legend", "probabilities", "score"] : ["type", "confidence", "probabilities", "choice"]);
    assert(prob(a.confidence));
    const options = score ? Object.fromEntries(q.criteria.map((label, i) => [i, label])) : q.criteria;
    keys(a.probabilities, Object.keys(options));
    const ps = Object.keys(options).map(option => a.probabilities[option]);
    assert(ps.every(prob) && Math.abs(ps.reduce((x, y) => x + y, 0) - 1) <= (score ? .020000000001 : .02001));
    const highest = Math.max(...ps);
    if (score) {
      assert.deepEqual(a.legend, options);
      assert(Number.isFinite(a.score) && a.score >= 0 && a.score <= ps.length - 1);
      assert(Math.abs(ps.reduce((sum, p, i) => sum + p * i, 0) - a.score) <= .005 * (1 + ps.length * (ps.length - 1) / 2) + 1e-12);
      return [k, ps.indexOf(highest)];
    }
    assert(Object.hasOwn(options, a.choice));
    return [k, a.probabilities[a.choice] < highest - 1e-12 ? "abstain" : a.choice];
  }));
}

function fakeResponse(body) {
  const answers = Object.fromEntries(Object.entries(body.questions).map(([k, q], i) => {
    if (q.type === "noul") return [k, { type: q.type, noul: i / 20 }];
    const score = q.type === "score";
    const options = score ? Object.fromEntries(q.criteria.map((label, i) => [i, label])) : q.criteria;
    const pick = score ? i % 4 : "equal";
    const a = {type: q.type, confidence: 1, probabilities: Object.fromEntries(Object.keys(options).map(k => [k, Number(k === String(pick))]))};
    return [k, { ...a, ...(score ? {score: pick, legend: options} : {choice: i === 0 ? "A" : pick}) }];
  }));
  return { model, usage: { input_tokens: 100, output_tokens: 10 }, answers };
}

function waitForWindow(now, last, recent, weight) {
  let next = Math.max(now, last + limits.minStartSpacingMs);
  while (recent.filter(x => x.at + 1000 > next).reduce((n, x) => n + x.weight, weight) > limits.estimatedInputTokensPerSecond) {
    next = recent.find(x => x.at + 1000 > next).at + 1000;
  }
  return next;
}

export async function runRanking(queue, dest, mode, keyFile) {
  const fake = mode === "fake";
  assert(queue.length > 0 && queue.length <= 300);
  assert((fake && !keyFile) || (mode === "live" && keyFile));
  const apiKey = fake ? null : readLiveKeyFile(keyFile, process.env.EVIDENCE_DESK_LIVE_KEY_ID).key;
  const cancelFile = process.env.EVIDENCE_DESK_CANCEL_FILE;
  const cancelled = () => cancelFile && existsSync(cancelFile);
  mkdirSync(dest, { mode: 0o700 });
  const save = (name, v) => writeFileSync(join(dest, name), JSON.stringify(v) + "\n", { mode: 0o600, flag: "wx" });
  const log = (v) => appendFileSync(join(dest, "requests.jsonl"), JSON.stringify(v) + "\n", { mode: 0o600 });
  const start = performance.now();
  let spent = 0, outputTokens = 0, requests = 0, settled = 0, unknown = 0, last = -Infinity, stop = null;
  const recent = [], inFlight = new Set(), stageStats = {};
  const base = { mode, model, max_requests_per_second: limits.maxRequestsPerSecond, retries: limits.retries, cap_usd: cap,
    per_request_reserve_tokens: perRequest, qrels_read: false, price_per_million_input: limits.referenceInputPricePerMillionUsd };
  save("identity.json", base);
  let state = queue.map(([id, gen]) => ({ id, gen, step: gen.next() }));
  for (const stage of stages) {
    const stats = stageStats[stage] = { planned: 0, requests: 0, response_fallbacks: 0, input_tokens: 0, output_tokens: 0 };
    state.forEach(q => { q.results = []; });
    const jobs = state.flatMap(q => q.step.value.map((body, i) => ({ q, i, body })));
    stats.planned = jobs.length;
    let stageSettled = 0;
    reportProgress(stage, 0, jobs.length);
    for (const { q, i, body } of jobs) {
      if (stop) break;
      assert.equal(body.model, model);
      const payload = JSON.stringify(body), bytes = Buffer.byteLength(payload);
      assert(bytes <= 45000 && Object.keys(body.questions).length <= 20);
      // Provider metering is authoritative for spend settlement. The bandwidth
      // window uses a padded workload estimate; a 429 stops instead of retrying.
      const weight = Math.ceil(bytes * .35) + 1024;
      while (!stop) {
        if (cancelled()) { stop = "cancelled"; break; }
        if (spent + (inFlight.size + unknown + 1) * perRequest > tokenBudget || inFlight.size >= limits.maxInFlight) {
          if (!inFlight.size) { stop = "budget_cap"; break; }
          await Promise.race(inFlight);
          continue;
        }
        if (!fake) {
          const now = performance.now(), next = waitForWindow(now, last, recent, weight);
          if (next > now) { await sleep(Math.ceil(next - now)); continue; }
          last = now;
          while (recent.length && recent[0].at + 1000 <= now) recent.shift();
          recent.push({at: now, weight});
        }
        break;
      }
      if (stop) break;
      const record = { seq: ++requests, stage, query_id: q.id, sha256: sha(payload),
        started_ms: performance.now() - start };
      stats.requests++;
      log({ event: "dispatch", ...record });
      if (!fake) last = recent[recent.length - 1].at = performance.now();
      const job = (async () => {
        let measured = false;
        try {
          const value = fake ? fakeResponse(body) : await liveTransport(payload, apiKey);
          const u = usage(value);
          measured = true;
          spent += u.input_tokens;
          outputTokens += u.output_tokens;
          stats.input_tokens += u.input_tokens;
          stats.output_tokens += u.output_tokens;
          record.usage = u;
          q.results[i] = decode(value, body);
          record.status = "assessed";
          record.judgments = q.results[i];
        } catch (error) {
          q.results[i] = null;
          if (!measured) unknown++;
          const reason = error.safeCode ?? (measured ? "invalid_answer_schema" : "transport_failed");
          if (!measured || reason === "model_mismatch") stop ??= reason;
          stats.response_fallbacks++;
          record.status = "unavailable";
          record.reason = reason;
        }
        log({ event: "settled", ...record });
        if (++stageSettled % 30 === 0) reportProgress(stage, stageSettled, jobs.length);
        if (++settled % 180 === 0 || stop) console.log(JSON.stringify({stage, settled, requests, cost_usd: fake ? 0 : spent * price, stop}));
      })();
      inFlight.add(job);
      job.then(() => inFlight.delete(job), () => { inFlight.delete(job); stop ??= "receipt_write_failed"; });
    }
    await Promise.allSettled(inFlight);
    reportProgress(stage, stageSettled, jobs.length);
    if (cancelled()) stop ??= "cancelled";
    if (stop) break;
    state.forEach(q => { q.step = q.gen.next(q.results); });
    console.log(JSON.stringify({ stage_complete: stage, ...stats }));
  }
  const elapsed_ms = Math.round(performance.now() - start);
  const receipt = { ...base, status: stop ? "INCOMPLETE" : "COMPLETE", stop, requests, settled, unknown_usage: unknown,
    input_tokens: spent, output_tokens: outputTokens, cost_usd: fake ? 0 : spent * price,
    max_liability_usd: fake ? 0 : (spent + unknown * perRequest) * price, elapsed_ms, stages: stageStats };
  if (!stop) {
    assert(state.every(q => q.step.done));
    const results = Object.fromEntries(state.map(q => {
      const final = Object.fromEntries(Object.entries(q.step.value).filter(([key]) => key !== "jobs"));
      assert(final.orders.every(o => new Set(o).size === 100 && o.length === 100));
      return [q.id, final];
    }));
    receipt.ranking_sha256 = sha(JSON.stringify(results) + "\n");
    receipt.fallbacks = Object.fromEntries(["full", "source", "pairwise"].map(s => [s,
      Object.values(results).filter(r => r[s + "_fallback"]).length]));
    if (fake) assert.deepEqual(receipt.fallbacks, {full: 0, source: 0, pairwise: queue.length});
    save("rankings-locked.json", results);
  }
  save("execution.json", receipt);
  console.log(JSON.stringify(receipt));
  if (stop) process.exitCode = 2;
}

assert.equal(waitForWindow(500, 496, [{at: 0, weight: 45000}, {at: 496, weight: 45000}], 45000), 1000);
assert.equal(waitForWindow(500, 496, [], 0), 640);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, dataset, dest, keyFile, ...rest] = process.argv.slice(2);
  assert(dataset && dest && !rest.length && ((mode === "fake" && !keyFile) || (mode === "live" && keyFile)));
  const queue = inputs(dataset);
  assert.equal(queue.length, 300);
  await runRanking(queue, dest, mode, keyFile);
}
