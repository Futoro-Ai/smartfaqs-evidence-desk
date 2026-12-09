import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const [customConfig, port = "3113", ...extra] = args.length === 1 && /^\d+$/.test(args[0])
  ? [undefined, args[0]]
  : args;
if ((customConfig && !isAbsolute(customConfig)) || !/^[1-9][0-9]{3,4}$/.test(port) || Number(port) < 1024 ||
    Number(port) > 65535 || extra.length) {
  console.error("Usage: npm run benchmark:reviewer -- [port | /absolute/reviewer.json [port]]");
  process.exit(2);
}
const root = fileURLToPath(new URL("../../", import.meta.url));
const defaultConfig = join(root, ".local/benchmarks/reviewer/reviewer.json");
const local = !process.env.VERCEL && !process.env.VERCEL_ENV;
const prepared = !customConfig && local && existsSync(defaultConfig);
const config = customConfig ?? (prepared ? defaultConfig : "");
if (config) accessSync(config, constants.R_OK);
const env = { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  EVIDENCE_DESK_REVIEW_CONFIG: config, EVIDENCE_DESK_REVIEW_PORT: port,
  EVIDENCE_DESK_SCIFACT_KEY_FILE: local ? join(root, ".env.local") : "", TYPESAFE_API_KEY: "" };

const server = spawn(process.execPath, [
  "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", port,
], {
  cwd: root, stdio: "inherit",
  env,
});
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => { process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1); });
