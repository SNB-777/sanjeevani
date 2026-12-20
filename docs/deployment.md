# SANJEEVANI deployment guide

P06.1 prepares a synthetic simulation for Mumbai (`ap-south-1`). The current [private Lambda procedure](AWS_CONTEXT.md) uses direct ZIP upload by the operator. The operator verified the deployed ZIP in [one private smoke batch](AWS_CONTEXT.md#verified-private-batch). Shared sessions and authentication remain future work.

## Local build

Use Windows PowerShell 5.1 from the repository root with the existing Python 3.13 environment. The first build downloads wheels from PyPI without installing or executing them.

```powershell
$env:SANJEEVANI_AI = 'off'
.\.venv\Scripts\python.exe -m pytest -q tests\test_lambda_handler.py tests\test_lambda_package.py
if ($LASTEXITCODE) { throw 'Verification failed' }
.\.venv\Scripts\python.exe infrastructure\package_lambda.py
if ($LASTEXITCODE) { throw 'Package build failed' }
Get-FileHash -Algorithm SHA256 deployment-artifacts\lambda\sanjeevani.zip
```

Repeat the build with `--offline` using the verified cache. Compare SHA-256 with the same source, lock, Python and zlib versions. Use only a successful build. The ignored directory `deployment-artifacts/lambda/` contains the `wheels/` cache, uploadable `sanjeevani.zip` and local `sanjeevani.json` inspection report with digest, sizes, dependencies and loader paths.

The [builder](../infrastructure/package_lambda.py) allowlists app files, verifies [wheel hashes](../infrastructure/requirements-lambda.txt), sets Unix permissions, normalizes timestamps and excludes test suites, training, development files and local configuration. It checks ZIP CRCs, Python syntax, wheel tags, ELF64 x86-64 headers, referenced glibc versions and shared library names. Static inspection cannot prove native loading or performance.

[AWS ZIP quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) allow 50 MB for direct compressed uploads and 250 MB extracted including layers and custom runtimes. Upload larger ZIPs through S3. Use no layers. [Lambda packaging guidance](https://docs.aws.amazon.com/lambda/latest/dg/python-package.html) identifies Amazon Linux 2023 with glibc 2.34 for Python 3.13.

The P06.1 Windows build produced 49,915,739 compressed bytes and 147,294,239 extracted bytes across 1,431 files. Two offline builds matched SHA-256 `fd95c61d4b5653c0b27f1005c4e48fb26ba8b030e476dcb22a0bfeedb0b5b34b`. Inspection found 173 x86-64 shared objects, a highest referenced glibc version of 2.27 and no missing bundled libraries in the recorded loader paths. Compiling the pinned OR-Tools Python source raised a boolean inversion deprecation warning for Python 3.16. Revalidate before changing runtime versions.

## Runtime audit

* The loopback HTTP server and Lambda call `backend.api.dispatch`. The ZIP retains top-level `backend/` and `data/` directories. Paths are module-relative and read-only. Delhi presets load from `data/delhi.json` at import. Report review loads `data/reports.json` on demand. No AWS SDK or writable storage is required.
* OR-Tools 9.15.6755 imports NumPy 2.5.5 and pandas 3.1.2 at module load, even for health. Retain CP-SAT, interval bindings, bundled shared libraries and declared dependencies absl-py, immutabledict, protobuf, typing-extensions, python-dateutil and tzdata. Keep runtime testing helpers imported by package code. Recheck hashes and native imports on upgrades.
* Duplicate scoring needs only standard Python and cached `backend/duplicate-v1.json` with character IDF values, feature order, folded coefficients, intercept and threshold. Verify the method in cloud tests because a missing model falls back to rules. Windows parity against an in-memory fit on the deterministic training split showed zero flag differences over 2,791 test and 2,280 challenge pairs. Maximum absolute probability difference was 4.44 × 10⁻¹⁶.
* [Offline training](ml-evaluation.md) and evaluation use scikit-learn, SciPy, NumPy and supporting packages. Exclude the training stack beyond shared dependencies. Keep pytest, build tools, Node and the frontend outside Lambda. The full Windows pin set stays in `backend/requirements.txt`.

## HTTP API v2

Use the `$default` stage and unprefixed paths. The adapter reads `requestContext.http.method` and `rawPath`. No route consumes query fields. POST accepts UTF-8 JSON objects including base64 transport. The decoded limit is 8 KiB except for **add, analyze and review** at 24 KiB. See [field limits and examples](../README.md#local-api).

Send a raw `scenario` with ordered groups, shelters, confirmed and arrived pairs and departed IDs. Returned snapshots add distances and a locked plan. Remove these computed fields before resubmitting. Assignments pair group IDs with shelter IDs or null. A plan contains assignments, accommodated and unassigned counts, person-metres and source. A result adds coverage and distance statuses. Omitting scenario defaults to the Delhi example except for queue operations where it is required. Extraction takes no scenario.

| Method and path | Additional input | Success response |
| --- | --- | --- |
| GET /api/health | — | status ok |
| GET /api/scenario | — | Original snapshot |
| GET /api/presets | — | Four named snapshots |
| GET /api/reports/demo | — | Scenario and reports |
| POST /api/scenario | — | Validated snapshot |
| POST /api/greedy | — | Plan |
| POST /api/optimize | — | Result with greedy baseline |
| POST /api/counterfactual | group, shelter, assignments | Alternative result, people and distance deltas, explanation |
| POST /api/marginal | — | Baseline, options, leaders, proof flag, message |
| POST /api/confirm | assignments | Updated snapshot |
| POST /api/close | shelter ID, optional assignments | Revised scenario, result, disruption report |
| POST /api/stay | shelter, group, action (arrive or depart) | Updated snapshot |
| POST /api/shelter | revised shelter, reviewed boolean | Updated snapshot |
| POST /api/reports/add | reports, pending report | Scenario, reports, ID, analysis, changed flag |
| POST /api/reports/analyze | reports, unresolved id | Same as add |
| POST /api/reports/review | reports, id, decision | Scenario, reports, changed flag |
| POST /api/reports/extract | synthetic true and text only | Available draft or manual fallback |

Expect JSON with no-store, 400 for malformed bodies or fields, 404 for unknown routes, 405 for unsupported methods, 413 for size, 415 for content type and generic 500 on unexpected exceptions. Extraction can return 429, 502, 503 or 504.

## HTTP API preparation

Use the [P06.3A operator guide](HTTP_API.md) for the existing function. This milestone uses API Gateway CORS and an explicit route list. The alternative architecture below is outside its scope.

## Future release options

The following checklist requires a separate release decision. The private milestone creates only one function. It excludes S3, versions, aliases, public access, hosting and infrastructure changes.

1. Obtain cost and scope approval. Budget for Lambda duration and requests, HTTP API traffic, logs, S3, CDN transfer and future provider usage. Set a cost alert, log retention, route throttling and concurrency ceiling. Avoid provisioned concurrency, a VPC and NAT for this demo.
2. Create a private encrypted artifact bucket in Mumbai with Block Public Access and lifecycle expiry. Upload the ZIP under a digest-specific key. Record version and digest. Keep it separate from static assets.
3. Precreate a log group. Create a Python 3.13 x86_64 Lambda from S3 with **1024 MB**, **30 seconds**, handler `backend.lambda_handler.handler`, `SANJEEVANI_AI=off` and `OPENBLAS_NUM_THREADS=1`. Leave provider settings unset. Publish a version and demo alias. Retain the prior version for rollback.
4. Connect HTTP API payload 2.0 to the alias. Limit methods and routes to the table plus OPTIONS as needed. Omit extraction or keep it disabled until protected. No public function URL. Start with restricted testing.
5. Serve `frontend/dist` over HTTPS. For example, use CloudFront and a separate private S3 origin with origin access control and root `index.html`. Forward relative `/api/*` to API Gateway with caching disabled, POST allowed, bodies and Content-Type preserved and the origin Host header. Hash navigation needs no rewrites. Preserve map attribution.
6. Same-origin hosting and the Vite proxy require no CORS setting. For cross-origin use set `SANJEEVANI_ORIGINS` to exact origins such as `https://demo.example,http://127.0.0.1:5173`. Remove local origins in production. Leave gateway-managed CORS off and forward Origin and preflight headers. Allowed preflights return 204, others 403. No wildcard or cookies. CORS controls browser reads only.

### Permissions

* The execution role trusts only `lambda.amazonaws.com`. Allow `logs:CreateLogStream` and `logs:PutLogEvents` on its own precreated log group streams. No runtime S3 or DynamoDB permissions.
* Grant `apigateway.amazonaws.com` `lambda:InvokeFunction` on the alias from this account and API execution ARN scoped to stage, methods and paths.
* Limit deployment rights to project artifact put/get/version reads, function code and configuration, versions, aliases, resource policy, log group and HTTP API routes, integration and stage. Limit `iam:PassRole` to that execution role and service. Separate infrastructure administration, static publishing and cleanup permissions. Allow static S3 reads only for the intended distribution.

### Gemini boundary

Lambda never consults local files for credentials. Manual entry remains available. Before enabling extraction require upstream authorization, shared global and per-caller quotas, provider spending controls, throttling and restricted key access. A warm worker's lock and three-second interval cannot bound concurrent instances. Gateway throttling alone cannot enforce a hard cost cap.

Only then remove the off switch, set `SANJEEVANI_LAMBDA_AI=enabled`, set `GEMINI_MODEL=gemini-3.5-flash-lite` and privately supply `GEMINI_API_KEY` in Lambda configuration. The adapter also requires Gateway authorizer context as a deployment guard. No identity verification is implemented here. Restrict direct invocation and configuration reads. Never log bodies, headers, keys or provider replies. Preserve synthetic consent. Local tests use mocks only.

### Future DynamoDB sessions

The React session currently owns the scenario, reports, proposals, dirty flag, stock, issues, activity and simulation ID. Its request gate discards stale completions within one tab. The stateless server validates submitted snapshots but cannot detect replacement of history.

* Use one on-demand table partitioned by `SIM#server-issued-random-id`. Store a bounded `STATE` item with version, expiry, raw snapshot, ledger and shelter operations. All roles read the same state. Derive previews and totals. Role switching and session IDs grant no authorization.
* Accept commands with expected version and unique command ID. Read consistently and validate against stored state. Bind approval to a server-generated proposal digest and version. In one transaction condition state replacement on matching version and unexpired session, increment version, and insert unique `CMD#id` and `EVENT#zero-padded-version` items with request digest, result reference and server time. Return the previous outcome for identical retries and reject ID reuse with different content. On conflict return 409, refresh and replan.
* Enforce session membership and authorized roles before sharing. Recheck synthetic fields, immutable reports, review transitions, group integrity, access, capacity and fixed placements. Count reservations once. Only incoming groups can arrive at their assigned shelter and only arrived groups can depart and retire their ID. Block closure with arrivals, preserve unaffected confirmations and enforce review on bed edits. Validate stock bounds and issue transitions. Never trust client totals, event authors or rewritten ledgers.
* Apply epoch-second TTL to every item. Reject expired sessions even before asynchronous deletion. Reset into a fresh partition. Limit state size and event retention. No persistence is implemented here.

## Cloud verification and cleanup

- [ ] Verify digest and runtime. Test cold and warm health and native solving. Measure startup, latency, peak memory and failures against the browser deadlines of eight seconds for simulation and twenty for extraction. Solver stages allow one second each and marginal analysis shares three seconds. Check log redaction.
- [ ] Check greedy 7 / 10,709 person-metres, optimum 9 / 9,097, G1 forced to A 7, extra bed at A and B 9 / 9,097 and 9 / 16,179. Verify statuses, closure recovery, arrival, departure and reviewed edits.
- [ ] Verify `duplicate-v1` ranks R1 first for R2. Test manual reporting, disabled extraction, non-ASCII and base64, malformed and oversized requests, preflight denial, throttling and all three roles over HTTPS.
- [ ] Roll back the alias and static build on failure. After the demo disable ingress, then remove distribution and origin access, API, invocation permission, alias, versions and function. Remove project roles, logs, alerts, object versions and buckets as authorized. Confirm no temporary resources or recurring charges remain.
