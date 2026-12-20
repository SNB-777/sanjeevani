# Cloud deployment context

## P06.4B · owner-reported production verification

The owner verified the DynamoDB table and TTL, updated Lambda function and SDK layer, 15 Lambda checks, 18 API routes and 22 HTTP checks. Cloud concurrency, replay, expiry and isolation passed. After the manual Amplify shared frontend release, the owner verified citizen submission from a Samsung device, coordinator review and optimization, shelter manager arrival, reverse synchronization and persistence across refresh. These are owner-reported live results. See the [operator runbook](P06_4B.md).

## Public deployment · 20 December 2026

The owner reported 21 successful HTTP checks and probes across the API deployment, including CORS and excluded routes. The local frontend used the verified API origin and POST /api/optimize returned HTTP 200. After manual Amplify deployment the owner added the exact origin `https://main.d1n3cen9ozh3xq.amplifyapp.com` to API Gateway CORS, redeployed the configuration to the `$default` stage and verified optimization from the [hosted app](https://main.d1n3cen9ozh3xq.amplifyapp.com/). P06.3B ran local tests only.

The original release had 16 explicit application routes in Mumbai. Cloud Gemini remains disabled and excluded. The private deployment procedure below predates the public release. Monitor API traffic, hosting, Lambda and logs. See [manual updates](deployment.md#amplify-hosting).

The operator deployed the private function `sanjeevani-backend` in Mumbai (`ap-south-1`) and verified this build by direct invocation. The earlier feasibility experiment was separate. The create-only script now stops on the existing function. Keep it for reproducibility, not for updates.

## Verified private batch

The operator reported 15 successful checks in one synthetic run on Python 3.13 x86_64, 1024 MB, 30 seconds, with Gemini disabled. Peak memory was 170 MB. These timings describe this batch only. They exclude browser and API Gateway latency and do not establish typical performance.

| Measurement | Time (ms) |
| --- | ---: |
| Initialization | 2398.65 |
| First optimization | 170.38 |
| Second optimization | 4.97 |
| Greedy | 1.92 |
| Counterfactual | 3.93 |
| Marginal capacity | 10.09 |
| Duplicate detection | 4.90 |

Greedy placed 7 of 9. Optimization placed all 9 at 9,097 person-metres. Forcing G1 to A reduced maximum coverage to 7. In the separate one-bed-short fixture, adding one bed at either A or B allowed 9 placements. No public endpoint was tested.

The [P06.3A HTTP API guide](HTTP_API.md) covers a separate public access decision and additional permissions. The instructions below apply only to the completed private deployment.

## Access boundary

Keep AWS commands with the operator. Never use root, request blanket access, inspect credential files or commit private account details. No IAM changes. Bedrock is excluded. Cloud Gemini stays disabled.

| Principal | Operations for this exercise |
| --- | --- |
| Operator | [STS GetCallerIdentity](https://docs.aws.amazon.com/cli/latest/reference/sts/get-caller-identity.html) requires no explicit allow. Limit `lambda:GetFunctionConfiguration`, `lambda:CreateFunction` and `lambda:InvokeFunction` to the exact unqualified `sanjeevani-backend` ARN in the expected account and region. |
| Operator passing a role | [iam:PassRole](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_passrole.html) for the existing role only with `iam:PassedToService` equal to `lambda.amazonaws.com`. The script constructs the ARN and never calls GetRole. |
| Execution role | Lambda can create a log group, create streams and write events. No database or storage access is needed. |

These are required capabilities and reported setup. Planning cannot prove effective write permissions, role trust or future resource state.

## Operator commands

Review [the PowerShell entry point](../infrastructure/deploy_lambda.ps1), [CLI helper](../infrastructure/deploy_lambda.py) and [smoke checks](../infrastructure/lambda_smoke.py). Use Windows PowerShell 5.1 from the repository root with the existing Python 3.13 environment, AWS CLI v2 and a valid private login. Enter the independently verified account number in the masked prompt. Keep credentials, raw logs and console output private.

Read-only plan

```powershell
.\infrastructure\deploy_lambda.ps1 -ExpectedAccountId (Read-Host 'Expected AWS account ID' -AsSecureString)
```

One deployment and verification batch, only after reviewing a successful plan

```powershell
.\infrastructure\deploy_lambda.ps1 -ExpectedAccountId (Read-Host 'Expected AWS account ID' -AsSecureString) -Apply
```

1. Both modes validate the exact [P06.1 ZIP](deployment.md#local-build), application files, size, CRC and pinned SHA-256. If the bytes differ, stop for build review. Never substitute a digest from an unreviewed ZIP.
2. Check the CLI version locally, then the full account and exact IAM user ARN with STS. Read the function configuration by exact ARN. The helper requests [structured CLI errors](https://docs.aws.amazon.com/cli/latest/userguide/cli-usage-error-format.html) with `--cli-error-format json`. Only the initial lookup can establish absence. It requires exit 254, empty stdout and one stderr object with `Code` equal to `ResourceNotFoundException`, `Type` equal to `User` and a function-not-found message matching the full expected ARN. An existing function, unexpected fields, malformed JSON or any other failure stops the batch.
3. Apply repeats preflight, then calls [CreateFunction](https://docs.aws.amazon.com/cli/latest/reference/lambda/create-function.html) once using direct `fileb://` upload. Use Python 3.13 x86_64, 1024 MB, 30 seconds, `backend.lambda_handler.handler`, `SANJEEVANI_AI=off`, `OPENBLAS_NUM_THREADS=1`. No S3 fallback, layers, alias, public permissions, triggers or provisioned concurrency.
4. Poll GetFunctionConfiguration up to 30 times, two seconds apart. Check Active state, ARN, role, size, runtime settings and Base64 of the binary SHA-256 digest. Make up to 15 sequential [synchronous invocations](https://docs.aws.amazon.com/cli/latest/reference/lambda/invoke.html) with retries disabled. Check transport, FunctionError, adapter status, JSON and results. Report only numeric duration, initialization and peak memory from log tails when available. Missing initialization data cannot establish a warm start.
5. Temporary ZIP copies, requests and responses stay under ignored `deployment-artifacts/lambda/` and are removed on normal exit and handled errors. Interruption may leave local files. Stop on any failure. After a create attempt, inspect the function privately before taking further action. There is no overwrite, automatic rollback or deletion.

## Cost and retention

One on-demand function remains after creation. The full batch allows 15 requests and up to 450 GB-seconds of handler time at the configured timeout, plus initialization and any [billable logging and storage](https://aws.amazon.com/lambda/pricing/). Actual usage varies. No recurring trigger is configured. The default Lambda log group may persist. Review charges and retention privately. Alerts do not cap spending. After the demo, separately authorize removal of the named function and its dedicated logs if no longer needed.
