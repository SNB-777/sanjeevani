# SANJEEVANI architecture

## Standalone simulation

The React, TypeScript and Vite frontend uses hash routes and one in-memory simulation per tab. Citizen, coordinator and shelter manager views share reports, plans, placements, supplies, issues and activity. Reset or refresh clears state. A role selection provides no authentication. MapLibre shows attributed tiles with straight-line estimates and an alternative list when the map is unavailable.

The local server and HTTP API v2 Lambda adapter call the same Python dispatcher. The [17 request and response contracts](deployment.md#http-api-v2) use synthetic data. The backend validates submitted snapshots and returns calculated results. It cannot verify shared history across clients.

* A fictional report starts pending. Optional local Gemini extraction requires consent. Manual entry remains available. The cloud milestone disables Gemini. Treat unknown details separately from explicit negatives.
* A JSON logistic model ranks possible duplicates. Only human verification changes demand. The [held-out synthetic evaluation](ml-evaluation.md) measured F1 of 0.6771 against 0.6608 for rules over 2,791 pairs. The separate 5,071-pair parity check compared exported predictions with scikit-learn. Neither establishes field accuracy.
* OR-Tools CP-SAT assigns whole compatible groups, maximizing coverage before minimizing person-metres at proven maximum coverage. Validate plans independently. Preserve the best feasible plan on timeout. Counterfactuals re-solve a forced placement against the same snapshot. Marginal comparisons test one extra bed per eligible shelter.
* External occupancy, reservations, buffers and fixed placements each count once. A group moves from incoming to arrived, then retires on departure. With ten beds, two external occupants and a group of three, free beds progress from 8 to 5 to 5 to 8. Block closure with arrivals. Preserve unaffected confirmations and review changes. Supplies are advisory.

## Shared simulation on loopback

[Local P06.4A](P06_4A.md) adds a Python command service and SQLite. A bearer capability determines the session and permitted role. The server stores the authoritative scenario, proposal, reports and operations. A revision condition protects each write. React polls scoped views while visible and restores the tab's grant after refresh. DynamoDB has a client-injected adapter with mock coverage only.

## Shared cloud release

The [P06.4B release](P06_4B.md) reuses the command service with consistent DynamoDB reads and conditional writes. The Lambda adapter separates direct IAM invocation for creation from the two HTTP API v2 routes for scoped reads and commands. The deployment includes a pinned SDK layer. Standalone requests do not require a database. See [owner verification](AWS_CONTEXT.md).

## Verification boundary

The [operator’s private Lambda batch](AWS_CONTEXT.md#verified-private-batch) passed all 15 direct invocations of the current ZIP with simulated API Gateway events. The owner also verified Amplify Hosting → API Gateway HTTP API → Lambda with a successful optimization. The original public app used 16 explicit routes, manual reporting and a build-time API origin. Gateway CORS includes the exact production origin. P06.4B adds two session routes with scoped demo invitations and 24-hour persistence. See the [P06.4 proposal](P06_4.md).
