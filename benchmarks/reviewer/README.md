# Evidence Desk SciFact reviewer package

This local wheel contains the frozen BM25F + BGE retrieval and JEV 1.13
ranking runtime, the SearchProtocol adapter, and a cache-enabled evaluator.
It does not include the Northstar demo, Next.js app, model weights, SciFact
data or labels, saved rankings, provider receipts, or credentials. One
optional cache argument was added to the existing evaluator; retrieval and
JEV request construction are unchanged. The allowlist binds the source files.

## Run from the local benchmark page

From the repository root on macOS or Linux with Node.js 22.18+, npm 10+,
uv, and unzip:

```sh
npm ci
npm run benchmark:setup -- --official-only
npm run benchmark:reviewer
```

Setup builds and installs the wheel and prepares pinned public inputs without
contacting JEV. It creates a private `.env.local` once. Use the local address
shown by the launcher, add your own TypeSafe key only for a paid run, and
choose **Run the official SciFact benchmark**. Review the run before approving
it. The page displays progress and offers the three native MTEB files after
verification. The hosted page stays read-only for paid runs.

## Keyless command-line rehearsal

Use the same installed package without starting the web app. Run from the
repository root after setup:

```sh
reviewer=.local/benchmarks/reviewer
out="$(mktemp -d)"
"$reviewer/mteb/bin/python" -BP -m evidence_desk_scifact \
  "$reviewer/reviewer.json" "$out/mock" --mock-jev
```

The rehearsal runs over the pinned public test split using fake judgments.
Its metadata has a distinct mock model name. This is a pipeline check, not a
benchmark result to submit. It generates the same native file types under
`mock/mteb-cache/results/` and does not read a key or send JEV requests.

For a separately approved fresh run, use a new output directory and
replace `--mock-jev` with `--approve-cap-usd 5.00`. The installed package
uses the private key file configured during setup. The same rate,
metering, and no-retry controls apply from the page and command line.
The files are for review, not automatic submission.

## Standalone build and registration

With Node.js, npm, and uv installed, run
`python3 -B benchmarks/reviewer/build.py /absolute/output-directory`
to build a local wheel. The builder verifies the runtime manifest and the
locked public Zod dependency. Install the wheel in a pinned MTEB
environment using uv. The runner does not need the repository or a Next.js
server after installation. It does need the pinned SciFact dataset, BGE
files, and interpreter paths in the generated reviewer configuration.

The proposed MTEB registry loader imports
`evidence_desk_scifact.load_evidence_desk` from the installed package.
The registry and the local live runner use `LuigiFischer.me/EvidenceDesk`
with revision `jev113-uniform-v2`. The mock run keeps a separate model name.
Declare `training_datasets={"SciFact"}` to disclose test-set use in
development, per the maintainer's guidance. This does not mean JEV was
trained on SciFact. Installing the package does not register the model
with MTEB or submit a leaderboard result.
