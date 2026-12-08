import { appendFileSync } from "node:fs";

export function reportProgress(stage, done) {
  const file = process.env.EVIDENCE_DESK_PROGRESS_FILE;
  if (file) appendFileSync(file, JSON.stringify({ stage, done }) + "\n", { mode: 0o600 });
}
