# Privacy

SmartFAQs Evidence Desk is a public synthetic-data demonstration.

The application itself does not require an account, use a database, submit
content to SmartFAQs services, or intentionally collect personal information.
All displayed sources and evidence are fictional and committed in this
repository in the synthetic demo. The separate hosted SciFact benchmark
showcase displays public aggregate results and a saved example. It does not
search the corpus or receive JEV credentials.

The hosting provider may process standard request metadata such as IP address,
user agent, request path, and timestamp under its own terms and privacy policy.
Do not enter personal, confidential, regulated, or customer information into
the demo.

The remote MCP endpoint processes tool arguments in memory for the duration of
the request. This repository does not implement application-level persistence
or analytics for those arguments.

## Local SciFact Workspace

Interactive SciFact search is available only on the loopback reviewer runner
with a configured key. `TYPESAFE_API_KEY` is read server-side from the
reviewer's private `.env.local` and remains on local disk until removed.
Setup creates that file without a credential and never overwrites its contents.
No page or tool takes or returns a key.
Local BM25 does not send queries to any provider. An explicit rerank sends
the query, up to ten bounded public abstract excerpts with titles, and the
authorization header directly from the local server to TypeSafe. Reviewers
should not enter personal or confidential information. A completed rerank
result can be shared by ID through the local tools; queries, rankings, and
keys are not written to a database or application log.

The optional full live benchmark is a separate human-approved local run.
Only public SciFact claims and candidate abstracts are sent to TypeSafe.
A key is read from the reviewer's private file and sent only as the
TypeSafe authorization header. The local output contains ranking and usage
receipts, not credentials. Nothing is automatically published.
