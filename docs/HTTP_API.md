# HTTP API operator guide

The owner reported 21 successful HTTP checks and probes across the API deployment, including CORS and excluded routes. The local frontend used the verified API origin and POST /api/optimize returned HTTP 200. After manual Amplify deployment the owner added the exact origin `https://main.d1n3cen9ozh3xq.amplifyapp.com` to API Gateway CORS, redeployed the configuration to the `$default` stage and verified optimization from the [hosted app](https://main.d1n3cen9ozh3xq.amplifyapp.com/). P06.3B ran local tests only. The original creation script and receipt predate the production CORS change. Do not rerun creation on the existing API.

## Shared update

Use [P06.4B](P06_4B.md) for the two invitation-protected session routes. The existing public API description below applies to the original 16 routes.

## Review the exposure first

Apply makes an **unauthenticated public API** in Mumbai. Any HTTP client can send synthetic calculations even if the browser origin is outside the allowlist. API Gateway requests, Lambda execution and CloudWatch logs can incur charges. No usage cap is enforced. Use a short demonstration window, monitor usage privately and remove public access afterwards. No hosting, S3, domain, WAF, VPC, NAT, monitoring extension, persistence or provisioned concurrency is created.

The script creates `sanjeevani-http-api` without a quick-create target. Each explicit route points to one Lambda proxy integration with payload v2.0 and a 30-second integration timeout. A manual deployment freezes the route set. The **stage** named `$default` serves root paths without a prefix. There is no default route, ANY method or proxy path. Auto-deploy stays off.

Stage creation includes a default rate of 5 requests per second and a burst of 10. These are [best-effort throttling targets](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html), with no guarantee of a hard aggregate limit. The script checks the stage, deployment and throttle values before adding invocation grants. No access log destination, request bodies or data tracing are configured.

[API Gateway handles CORS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html), including preflight responses. It ignores backend CORS headers. Leave Lambda unchanged. Original creation settings allow only `http://127.0.0.1:5173` and `http://localhost:5173`, GET, POST, OPTIONS, Content-Type and no credentials. To include one reviewed production site before first creation, set `PRODUCTION_ORIGIN` in the API helper to its exact HTTPS origin. For a deployed API review and update its CORS list separately, deploy a new snapshot with throttles preserved, remove development origins when appropriate and repeat both positive and negative browser checks. Never rerun the creation script as an update.

## Route review

The [API contract](deployment.md#http-api-v2) lists request and response fields. Success never dispatches anyone. All simulation changes return a new snapshot to the caller with no persistent side effects. Use only synthetic fixtures. Schema enforcement cannot detect all personal information or prove that submitted data is fictional.

| Explicit route | Exposure and cost |
| --- | --- |
| GET /api/health | Status only for verification. Cold imports include OR-Tools. |
| GET /api/scenario | Original synthetic reference snapshot for verification. |
| GET /api/presets | Four small synthetic scenarios for startup and comparisons. |
| GET /api/reports/demo | Four synthetic observations for startup and duplicate checks. |
| POST /api/scenario | Validate edits and compute at most 64 × 32 straight-line distances. |
| POST /api/greedy | Compare compatible shelters in arrival order. No solver. |
| POST /api/optimize | Greedy baseline and CP-SAT. Each of two stages has one second. |
| POST /api/counterfactual | Validate a displayed plan and run one forced comparison with the same solver bounds. |
| POST /api/marginal | Highest repeated work. Baseline and up to 32 one-bed trials share three seconds of solver time. |
| POST /api/confirm | Validate complete assignments and return locks without solving. |
| POST /api/close | Reject on-site closures, preserve unaffected locks and solve one recovery plan. |
| POST /api/stay | Check a single arrival or departure and recalculate the snapshot. |
| POST /api/shelter | Validate one revised shelter and existing locks. No solver. |
| POST /api/reports/add | Add one pending observation and rank up to 14 pairs. |
| POST /api/reports/analyze | Score up to 14 pairs using the local JSON classifier. |
| POST /api/reports/review | Validate one decision and updated demand. Human verification remains required. |

The Lambda adapter limits decoded requests to 8 KiB, or 24 KiB for the three report queue operations. Reports cap at 15 per snapshot. The solver budget excludes parsing, model building and fallback validation. Requests can still incur charges before validation. The UI calls all listed routes except the two verification GETs for health and the original scenario.

**POST /api/reports/extract is omitted.** Cloud clients offer manual entry. No provider secrets or AI calls are needed. The local Vite proxy retains consent-based optional extraction.

## Original procedure for a fresh environment

Review [PowerShell](../infrastructure/deploy_api.ps1), [the API helper](../infrastructure/deploy_api.py), [shared CLI safeguards](../infrastructure/deploy_lambda.py) and [HTTPS checks](../infrastructure/http_smoke.py). Use Windows PowerShell 5.1 from the repository root with the existing Python 3.13 environment and AWS CLI v2 supporting structured errors. Run only one operator session. Do not run the private Lambda creation script again.

Read-only plan

```powershell
.\infrastructure\deploy_api.ps1 -ExpectedAccountId (Read-Host 'Expected AWS account ID' -AsSecureString)
```

After successful planning and scope review, one create-and-verify batch

```powershell
.\infrastructure\deploy_api.ps1 -ExpectedAccountId (Read-Host 'Expected AWS account ID' -AsSecureString) -Apply
```

The plan checks CLI v2, STS identity, the exact expected account and the configured developer identity, active function configuration, role, code digest, disabled AI, regional API name conflicts and any previous local receipt. It performs no writes or HTTP probes. It cannot establish write permissions. Apply repeats the checks. Unexpected CLI errors stop the operation without displaying native output.

| Service | Operations | Operator permissions |
| --- | --- | --- |
| STS | GetCallerIdentity | No explicit grant required. |
| Lambda | GetFunctionConfiguration and two AddPermission calls | `lambda:GetFunctionConfiguration` and `lambda:AddPermission` only for `sanjeevani-backend`. Limit the grant principal to API Gateway. No PassRole or Lambda update. |
| API Gateway V2 reads | GetApis, GetApi, GetRoutes, GetStage, GetDeployment when pending | `apigateway:GET` on the regional APIs collection and corresponding project resources. |
| API Gateway V2 writes | CreateApi, CreateIntegration, CreateRoute × 16, CreateDeployment, CreateStage | `apigateway:POST` on the APIs collection and the new API's integrations, routes, deployments and stages collections. Scope by region and API name where supported. |

See the [management resource reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_apigatewayv2.html) and [Lambda invocation permissions](https://docs.aws.amazon.com/lambda/latest/dg/services-apigateway.html). The two resource-policy statements allow only `apigateway.amazonaws.com` to invoke this function from the verified account, API ID, `$default` stage, GET or POST, and `/api/*`. That policy path scope covers future paths under the same prefix, so review every future route. No IAM user or role changes.

The script stores non-secret IDs, origin settings, route keys, stage, permission statement IDs, endpoint and progress in ignored `deployment-artifacts/http-api/deployment.json`. It creates this receipt exclusively before the first write. Keep it private. API names are not atomic locks across machines. The script checks for conflicts again before publication. Avoid concurrent operators.

Expect up to 24 sequential HTTPS requests, including bounded readiness probes, allowed and unrelated origins, an unknown path and an empty POST to the excluded route (both must return 404), and 14 shared Lambda fixture checks through duplicate analysis, departure and invalid JSON. Only readiness is retried. Blocking an unrelated browser origin means returning no allowed-origin header. A public GET can still return 200. Keep only sanitized evidence.

## Frontend selection

After a verified batch, use the receipt in a fresh PowerShell session. The URL is public configuration. Never put keys, tokens, account details or private data in Vite variables.

```powershell
$receipt = Get-Content -Raw -LiteralPath .\deployment-artifacts\http-api\deployment.json | ConvertFrom-Json
if ($receipt.status -ne 'verified') { throw 'API verification incomplete' }
$env:VITE_API_BASE_URL = $receipt.endpoint
npm.cmd --prefix frontend run dev -- --strictPort
```

Use port 5173. Restart Vite after configuration changes. For a static build set the same variable before `npm.cmd --prefix frontend run build`. Only the root HTTPS Mumbai execute-api origin is accepted. An invalid configured target stops the build. Cloud request failures remain visible and never switch to local processing. After stopping Vite, clear the variable with `Remove-Item Env:VITE_API_BASE_URL` and restart to return to the local proxy. Leave it unset for ordinary development.

## Partial failure, rollback and cleanup

Creation stops on any mismatch, permission denial or lost response. No automatic update, resume or deletion. A failed check after either grant can leave public routes live. The receipt may lag the last write. Reconcile the actual regional API, stage, deployment, integrations, route inventory and policy against the receipt, including any pending statement. Never adopt or remove an unrelated API with the same name.

1. With separate operator approval, disable access promptly by removing the confirmed project's stage or API. Remove only this API's Lambda permission statements, named `sanjeevani-<api-id>-GET` and `sanjeevani-<api-id>-POST`. Review the policy even after an interrupted grant.
2. Remove the confirmed API if it remains. Check that its endpoint is unreachable and that its grants are absent. These actions require separately reviewed `apigateway:DELETE`, `lambda:GetPolicy` and `lambda:RemovePermission` rights. Keep the verified private Lambda, execution role and unrelated resources intact.
3. Return the browser to local mode. Archive the receipt outside the active path only after confirming cleanup. If a creation response was lost and ownership is uncertain, stop for operator review. Never remove the receipt merely to bypass a conflict.
