# SANJEEVANI architecture

## Implemented locally

The React, TypeScript and Vite frontend uses hash routes and one in-memory simulation per tab. Citizen, coordinator and shelter manager views share reports, plans, placements, supplies, issues and activity. Reset or refresh clears state. A role selection provides no authentication. MapLibre shows attributed tiles with straight-line estimates and an alternative list when the map is unavailable.

The local server and HTTP API v2 Lambda adapter call the same Python dispatcher. The [17 request and response contracts](deployment.md#http-api-v2) use synthetic data. The backend validates submitted snapshots and returns calculated results. It cannot verify shared history across clients.

* A fictional report starts pending. Optional local Gemini extraction requires consent. Manual entry remains available. The cloud milestone disables Gemini. Treat unknown details separately from explicit negatives.
* A JSON logistic model ranks possible duplicates. Only human verification changes demand. The [held-out synthetic evaluation](ml-evaluation.md) measured F1 of 0.6771 against 0.6608 for rules over 2,791 pairs. The separate 5,071-pair parity check compared exported predictions with scikit-learn. Neither establishes field accuracy.
* OR-Tools CP-SAT assigns whole compatible groups, maximizing coverage before minimizing person-metres at proven maximum coverage. Validate plans independently. Preserve the best feasible plan on timeout. Counterfactuals re-solve a forced placement against the same snapshot. Marginal comparisons test one extra bed per eligible shelter.
* External occupancy, reservations, buffers and fixed placements each count once. A group moves from incoming to arrived, then retires on departure. With ten beds, two external occupants and a group of three, free beds progress from 8 to 5 to 5 to 8. Block closure with arrivals. Preserve unaffected confirmations and review changes. Supplies are advisory.

## Verification boundary

The [operator’s private Lambda batch](AWS_CONTEXT.md#verified-private-batch) passed all 15 direct invocations of the current ZIP with simulated API Gateway events. Browser connectivity, hosted static assets, live concurrency, authentication and persistent sessions remain unverified. See [AWS context](AWS_CONTEXT.md) for operating limits.

## Future release decisions

1. Review static HTTPS hosting, including Amplify eligibility and cost. The app defaults to relative `/api` paths and accepts a reviewed AWS origin via `VITE_API_BASE_URL`. The [HTTP API plan](HTTP_API.md) uses 16 explicit routes and gateway-managed CORS. Keep experimental extraction inaccessible. Restrict origins, methods, service invocation permissions, request sizes and rates. Verify signed-out and wrong-origin behavior. Exclude free text from logs.
2. If shared sessions are needed, use a server-issued opaque simulation identifier, a bounded authoritative DynamoDB snapshot, an expected revision, atomic conditional updates and idempotent command IDs. Enforce expiry on reads and writes, with TTL cleanup later. Revalidate roles, capacity, reports, confirmations and transitions server-side. Return 409 for stale versions, refresh and replan. Two competing requests for the final bed must yield one accepted reservation. Poll only visible active sessions.
3. Retain per-tab simulations if isolation and consistency cannot be demonstrated. Describe the limit to viewers. Bedrock is excluded and no live assistance or dispatch is provided.
