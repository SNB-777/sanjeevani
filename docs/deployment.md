# SANJEEVANI deployment guide

P06.1 prepares a synthetic simulation for Mumbai (`ap-south-1`). The current [private Lambda procedure](AWS_CONTEXT.md) uses direct ZIP upload by the operator. The operator verified the deployed ZIP in [one private smoke batch](AWS_CONTEXT.md#verified-private-batch). Shared sessions and authentication remain future work.

## Shared deployment

Use the [P06.4B runbook](P06_4B.md) for the session release, verification and rollback. Preserve the deployed ZIP. The original build below describes the earlier source revision. Its entry point now stops on the shared cloud source tree.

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

## Amplify hosting

The owner reported 21 successful HTTP checks and probes across the API deployment, including CORS and excluded routes. The local frontend used the verified API origin and POST /api/optimize returned HTTP 200. After manual Amplify deployment the owner added the exact origin `https://main.d1n3cen9ozh3xq.amplifyapp.com` to API Gateway CORS, redeployed the configuration to the `$default` stage and verified optimization from the [hosted app](https://main.d1n3cen9ozh3xq.amplifyapp.com/). P06.3B ran local tests only.

The owner used Amplify Hosting **Deploy without Git**. The first Windows Compress-Archive ZIP stored backslashes, causing JS and CSS 404s. Repacking the contents using Python with forward slashes and index.html at the root fixed loading.

### Future manual update

Use Windows PowerShell 5.1 from the repository root with the existing verified local receipt. Retain the previous working ZIP separately. The public origin is build configuration. Never supply secrets.

```powershell
$ErrorActionPreference = 'Stop'
$api = Get-Content -Raw -LiteralPath .\deployment-artifacts\http-api\deployment.json | ConvertFrom-Json
if ($api.status -ne 'verified' -or $api.endpoint -cnotmatch '^https://[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com$') { throw 'Verify API origin first' }
$env:VITE_API_BASE_URL = $api.endpoint
npm.cmd --prefix frontend run build
if ($LASTEXITCODE) { throw 'Build failed' }
.\.venv\Scripts\python.exe infrastructure\package_frontend.py
if ($LASTEXITCODE) { throw 'Packaging failed' }
```

Build first. Packaging alone cannot prove which origin was selected. The script validates the current HTML and JS/CSS layout, asset references and archive integrity. Review new asset types before extending the allowlist. Marker checks cannot detect every possible embedded secret.

After release approval, choose the existing Amplify app and main branch and manually upload only `deployment-artifacts/amplify/sanjeevani.zip`. Git pushes do not publish this site. Check index.html, JS and CSS responses, then a fictional optimization from the hosted origin. Roll back by uploading the previous working ZIP. A changed origin requires a separately reviewed exact CORS entry and stage redeployment. Clear the variable with `Remove-Item Env:VITE_API_BASE_URL` before restarting local Vite.

See [HTTP API controls and rollback](HTTP_API.md) and the [P06.4 proposal](P06_4.md). Keep Gemini disabled and manual entry available. Review Amplify, API, Lambda and log costs and cleanup separately after the demo.
