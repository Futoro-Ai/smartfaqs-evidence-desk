import { createHash, randomUUID } from "node:crypto";
import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

import { readLiveKeyFile } from "../../../benchmarks/mteb_rehearsal/scifact_live_key.mjs";
import recipe from "../../../benchmarks/mteb_rehearsal/scifact300/recipe.json";
import { buildSciFactBenchmark } from "../../../scripts/benchmarks/scifact-lib.mts";
import { isReviewerOrigin, localReviewerPort } from "@/lib/benchmarks/runner";
import { BM25F_BODY_ONLY_WEIGHTS, BM25F_FIELD_WEIGHTS, rankEvidenceCatalog } from "@/lib/evidence/ranking";
import { resultLimit, type SciFactResult } from "./contracts";

const corpusPath = ".local/benchmarks/beir-scifact/data/corpus.jsonl";
const maxCorpusBytes = 16 * 1024 * 1024;
const maxProviderBytes = 64 * 1024;
const abstractLimit = 1600;
const titleLimit = 480;
const resultLifetime = 10 * 60_000;
const weights = { ...BM25F_BODY_ONLY_WEIGHTS, title: BM25F_FIELD_WEIGHTS.title };
const corpusRow = z.object({ _id: z.string().regex(/^\d{1,20}$/),
  title: z.string(), text: z.string().trim().min(1) });
const providerAnswer = z.strictObject({ type: z.literal("noul"), noul: z.number().min(0).max(1) });
const providerResult = z.strictObject({
  model: z.literal("jev-1.13.0"),
  answers: z.record(z.string(), providerAnswer),
  usage: z.strictObject({ input_tokens: z.int().min(0).max(64000), output_tokens: z.int().min(0).max(64000) }),
});

type Session = {
  corpus?: ReturnType<typeof loadCorpus>;
  reranking: boolean;
  lastRerank?: { result: SciFactResult; expires: number };
};
// Next bundles the API and MCP routes separately. One local process owns this index and share result.
const localProcess = globalThis as typeof globalThis & { evidenceDeskSciFact?: Session };
const session = localProcess.evidenceDeskSciFact ??= { reranking: false };

function localKey() {
  if (!localReviewerPort()) return;
  const file = process.env.EVIDENCE_DESK_SCIFACT_KEY_FILE;
  if (!file) return;
  try {
    return readLiveKeyFile(file).key;
  } catch {
    return undefined;
  }
}

export function scifactAccess(request: Request, requireOrigin = false) {
  const port = localReviewerPort();
  if (!port || !localKey()) return { allowed: false, status: 404 } as const;
  if (!isReviewerOrigin(request, port, requireOrigin)) return { allowed: false, status: 403 } as const;
  return { allowed: true, origin: "http://127.0.0.1:" + port } as const;
}

function corpusFile() {
  return join(process.cwd(), corpusPath);
}

export async function hasSciFactCorpus(): Promise<boolean> {
  const file = await stat(corpusFile()).catch(() => null);
  return !!file && file.isFile() && file.size > 0 && file.size <= maxCorpusBytes;
}

async function loadCorpus() {
  const file = await open(corpusFile(), "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > maxCorpusBytes) throw new Error("corpus_unavailable");
    const buffer = await file.readFile();
    if (buffer.length > maxCorpusBytes ||
        createHash("sha256").update(buffer).digest("hex") !== recipe.dataset.file_sha256["corpus.jsonl"]) {
      throw new Error("corpus_unavailable");
    }
    const rows = buffer.toString("utf8").trimEnd().split("\n");
    if (rows.length !== recipe.dataset.corpus_documents) throw new Error("corpus_unavailable");
    return buildSciFactBenchmark(rows.map((line) => {
      const { _id, title, text } = corpusRow.parse(JSON.parse(line));
      return { doc_id: _id, title: title.trim() || _id, abstract: [text] };
    }), []);
  } finally {
    await file.close();
  }
}

export async function searchSciFact(query: string): Promise<SciFactResult> {
  session.corpus ??= loadCorpus().catch(() => {
    session.corpus = undefined;
    throw new Error("corpus_unavailable");
  });
  const { sections, chunks, searchIndex } = await session.corpus;
  const { results } = rankEvidenceCatalog(sections, chunks, {
    sourceRef: "source:scifact", query, resultLimit, searchIndex, structuralBoost: false, fieldWeights: weights,
  });
  return { source: "BEIR SciFact", method: "bm25", results: results.map(({ chunk, score }, index) => ({
    rank: index + 1, documentId: chunk.sectionRef.slice("section:scifact-".length),
    title: chunk.label.slice(0, titleLimit), excerpt: chunk.content.slice(0, abstractLimit), score,
  })) };
}

export function readSciFactRerank(resultId: string): SciFactResult | null {
  const last = session.lastRerank;
  if (!last || last.expires <= Date.now()) return null;
  return last.result.resultId === resultId ? last.result : null;
}

async function judge(query: string, original: SciFactResult, key: string): Promise<SciFactResult> {
  const { instruction, criteria } = recipe.protocol.full_text;
  const questions = Object.fromEntries(original.results.map(({ title, excerpt }, index) => [
    "candidate_" + index,
    { type: "noul", instructions: { candidate_passage: title + "\n" + excerpt, question: instruction }, criteria },
  ]));
  const body = JSON.stringify({ model: recipe.model, state: { query }, questions });
  if (Buffer.byteLength(body) > 45_000) throw new Error("request_too_large");
  const response = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body,
  });
  if (response.status !== 200 || !response.body ||
      Number(response.headers.get("content-length")) > maxProviderBytes) {
    await response.body?.cancel();
    throw new Error("provider_unavailable");
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxProviderBytes) {
        await reader.cancel();
        throw new Error("provider_unavailable");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const { answers } = providerResult.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  if (Object.keys(answers).length !== original.results.length ||
      Object.keys(questions).some((id) => !Object.hasOwn(answers, id))) throw new Error("invalid_provider_result");

  const results = original.results.map((row, index) => ({ ...row, score: answers["candidate_" + index].noul }))
    .sort((a, b) => b.score - a.score || a.rank - b.rank)
    .map((row, index) => ({ ...row, rank: index + 1 }));
  return { source: "BEIR SciFact", method: "jev-1.13.0", results, resultId: randomUUID() };
}

export async function rerankSciFact(query: string): Promise<SciFactResult | null> {
  const key = localKey();
  if (!key || session.reranking) return null;
  session.reranking = true;
  try {
    const original = await searchSciFact(query);
    if (original.results.length < 2) return original;
    try {
      const result = await judge(query, original, key);
      session.lastRerank = { result, expires: Date.now() + resultLifetime };
      return result;
    } catch {
      return { ...original, rerankUnavailable: true };
    }
  } finally {
    session.reranking = false;
  }
}
