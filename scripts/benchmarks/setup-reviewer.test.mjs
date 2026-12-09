import { chmodSync, linkSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { prepareKeyFile } from "./setup-reviewer.mjs";

let directory;
let envFile;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "scifact-setup-test-"));
  envFile = join(directory, ".env.local");
});

afterEach(() => rmSync(directory, { force: true, recursive: true }));

it("creates a blank key slot with owner-only permissions", () => {
  expect(prepareKeyFile(directory)).toBe(envFile);
  expect(parseEnv(readFileSync(envFile, "utf8")).TYPESAFE_API_KEY).toBe("");
  expect(statSync(envFile).mode & 0o777).toBe(0o600);
});

it("never replaces an existing key or other settings on repeat setup", () => {
  const contents = "TYPESAFE_API_KEY=local_test_value\nUNRELATED_CONFIG=keep\n";
  writeFileSync(envFile, contents);
  chmodSync(envFile, 0o644);
  prepareKeyFile(directory);
  prepareKeyFile(directory);
  expect(readFileSync(envFile, "utf8")).toBe(contents);
  expect(statSync(envFile).mode & 0o777).toBe(0o600);
});

it.each([symlinkSync, linkSync])("does not write through a linked key file (%s)", (link) => {
  const target = join(directory, "existing-file");
  writeFileSync(target, "do not touch\n");
  chmodSync(target, 0o644);
  link(target, envFile);
  expect(() => prepareKeyFile(directory)).toThrow();
  expect(readFileSync(target, "utf8")).toBe("do not touch\n");
  expect(statSync(target).mode & 0o777).toBe(0o644);
});
