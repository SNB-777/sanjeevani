# SANJEEVANI development guide

## Product

Build a cold-wave shelter allocation simulation for a Delhi coordinator. The main question is whether the same beds can accommodate more people if intact groups are assigned together. Support a volunteer reporting a group and a shelter manager updating capacity through lightweight views in the same demo.

Use fictional reports and shelters. Label the simulation in every view. Never request real personal details, imply live availability or dispatch assistance. A role switcher demonstrates workflows and provides no authorization.

## Working agreements

Read [AWS context](docs/AWS_CONTEXT.md), [architecture](docs/ARCHITECTURE.md) and the [execution plan](docs/EXECUTION_PLAN.md) before deployment work. The operator verified private Lambda deployment in P06.2A. Public release requires separate review. The operator runs cloud commands personally.

- Keep changes focused on the requested milestone. Preserve existing work. Explain the important decisions in plain language and report commands run, results, and anything unverified.
- Work inside this repository. Leave external feasibility experiments separate. Record genuine development history and credit third-party code, data, libraries and AI tools in the submission materials.
- Use the project virtual environment with Python 3.13. Target Windows PowerShell 5.1 for local instructions. Keep Python dependencies reproducible and commit the frontend lockfile. Avoid requiring Docker for everyday development.
- Use synthetic fixtures and deterministic seeds. Do not invent test results or claim field validation. Keep the README accurate as features become usable.
- Keep secrets out of code, logs, browser bundles and commits. Keep credential files outside the repository. Use placeholders in example configuration. Use project-scoped IAM permissions for AWS work. Explain potential cost and scope before provisioning resources.

## Architecture

- Use React, Vite, TypeScript and Tailwind for the frontend, MapLibre GL JS with attributed OpenFreeMap tiles for the map, and small Python modules behind a Lambda handler.
- Separate domain logic from AWS calls. Target API Gateway, Lambda and DynamoDB in Mumbai (ap-south-1). Prefer a static frontend build. Bedrock is excluded. Keep cloud Gemini disabled for the private Lambda milestone.
- Bound request sizes and solver time. For shared state, condition approval on the version used to generate the plan. Reject stale changes, refresh and replan. Avoid counting confirmed beds twice.
- Keep the first end-to-end workflow small. Defer supply logistics, 3D rendering, autonomous dispatch and production accounts.

## Allocation and review

- Model every group as assigned to one compatible open shelter or explicitly unassigned. Keep groups intact, respect accessibility, and deduct occupancy, reservations and buffers once. Flag inconsistent counts for review.
- Use OR-Tools CP-SAT. Maximize accommodated people first. Only after proving that maximum, fix it and minimize total person-metres. Distances are straight-line estimates, never road routes. Keep coordinate order explicit.
- Independently validate raw assignments before accepting them. Preserve the best valid result under the same constraints, including the greedy baseline, on solver timeout. Report true solver status and distinguish feasible from proven optimal. Never read solution values from UNKNOWN.
- For "Why this shelter?", force the requested alternative and solve again using the same snapshot. Only claim a necessary trade-off when supported by proof. Flag unassigned groups for human review.
- On closure preserve unaffected confirmed placements. Replan affected groups and show changes before approval.
- Use ML to flag possible duplicate reports for human review. Do not automatically merge, discard or assign people based on model scores. Evaluate on held-out incidents with no incident shared across train and test. Compare against simple rules.

## Interface and testing

- Lead with a readable map, request queue and contextual details. Emphasize the coordinator's next action and changes between plans. Use restrained typography, clear labels, keyboard access and reduced-motion support. Pair color with text or shapes.
- Support loading, empty, error and map-unavailable states. Keep a usable list when the map fails. Preserve attribution and label straight-line connections.
- Test small cases against exhaustive enumeration. Include insufficient capacity, incompatible shelters, closures, duplicate assignments, timeouts and stale approvals as the relevant features are added. Compare more than one greedy order. Report timings and measurements with their scenario and limitations.
