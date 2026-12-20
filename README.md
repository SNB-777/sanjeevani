# SANJEEVANI

**Nine people need shelter. Nine beds are available. How can two people still be left without a place?**

Imagine a cold night in Delhi. One shelter has five free beds and another has four. Three groups of four, three and two people arrive in that order. All prefer the first shelter, and each group needs to stay together.

If the group of four takes the nearest shelter, the group of three takes the second. Each shelter now has one free bed. The last two people cannot stay together. Sending the first group to the four-bed shelter leaves exactly five beds together for the other two groups.

This fictional example illustrates why the order of decisions matters. Other arrival orders can also produce a complete placement.

## Project status

The [hosted three-role simulation](https://main.d1n3cen9ozh3xq.amplifyapp.com/) for AWS Winter Hacks 2026 compares whole-group allocation methods, tests the value of an extra bed, and replans after a fictional shelter closes. The hosted demo supports standalone and invited shared simulations.

**Local P06.4A** adds optional [shared simulations](docs/P06_4A.md) with SQLite. Start the local server and Vite, select a preset, then use Share simulation. Keep each role invitation private. Standalone mode remains the default. The [P06.4B operator runbook](docs/P06_4B.md) covers the deployed shared simulation, owner-created invitations, IAM and rollback. See [owner-reported live checks](docs/AWS_CONTEXT.md).

**Local P07 preview** opens on a Delhi winter illustration created for this project with Codex. Toggle the bed diagram or choose **Start guided demo** and then **Try Optimize** to compare the same three groups. **Explore city scale** opens a standalone fictional Delhi scenario with 40 groups, 160 people and 159 usable beds at 12 shelters. Choose Optimize, then select a marker to see its connections. Timed solver runs can vary. Check the returned proof status before drawing conclusions. Invited shared sessions still use the server presets.

## Local setup

Use Windows PowerShell 5.1 from the repository root. This setup was prepared with Node.js 24.12.0, npm 11.6.2 and Python 3.13.1 on Windows x64. Create the virtual environment only if it is missing.

```powershell
if (-not (Test-Path .\.venv\Scripts\python.exe)) { py -3.13 -m venv .venv }
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m pytest -q
node --test tests/report-state.mjs tests/coordinator.mjs tests/roles.mjs tests/cloud-api.mjs tests/shared.mjs tests/city.mjs
Set-Location frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run build
```

The build includes TypeScript checking. Start the API from the repository root in one PowerShell window.

```powershell
.\.venv\Scripts\python.exe -m backend.server
```

Start Vite from the repository root in a second window.

```powershell
Set-Location frontend
npm.cmd run dev
```

Open the URL printed by Vite (normally http://127.0.0.1:5173/). Vite proxies /api to http://127.0.0.1:8000. Stop each server with Ctrl+C. Both listen on loopback. No cloud credentials are needed.

## Try the simulation

The coordinator opens on **Overview**. The hash routes work on a static host without rewrite rules. Use the navigation or browser Back and Forward within this tab to keep the same in-memory simulation, drafts and decisions. Loading a URL in a fresh tab starts a new simulation.

| Route | Workflow |
| --- | --- |
| `#/citizen/report` | Submit a fictional report with an English or Hindi interface. |
| `#/manager/shelter` | Select a shelter, process stays, update beds and stock, and flag issues. |
| `#/coordinator/overview` | Check verified demand, pending reports, placements and free beds. |
| `#/coordinator/reports` | Add fictional observations, compare one candidate at a time and decide how to count each report. |
| `#/coordinator/allocation` | Compare plans, inspect locations, edit groups and confirm or release placements. |
| `#/coordinator/shelters` | Inspect deductions, edit capacity, add shelters, close or reopen them and review recovery. |
| `#/coordinator/activity` | See completed actions in local time, newest first. This history is temporary and has no audit guarantees. |

**Demo role** switches views in one browser tab. It provides no authentication or access control. Citizen, coordinator and manager views share one simulation and a temporary activity timeline.

### Try all three roles

1. Choose **Sudden shelter closure** for 14 usable beds. Switch to **Citizen**. Try the Hindi interface or choose the English garden gate example and use **Enter details manually**. Enter two people and select **Garden gate**. The optional map never requests device location.
2. Confirm the summary and submit. Keep the generated reference. The simulated date is 18 December 2026. The clock starts at 20:15 plus one minute per existing report. The coordinator can adjust the time during report creation.
3. Switch to **Coordinator**. The new pending report leaves verified demand at nine. In Reports choose **Keep separate** and explicitly verify group size and step-free access. For this example choose two people and No. In Allocation optimize, confirm and check the assignment by reference.
4. Switch to **Shelter manager** and select the assigned demo shelter. Mark the reservation arrived, update stock and flag a fictional issue. In **Coordinator → Shelters** acknowledge the issue and resolve it when appropriate. Check **Activity** for the roles and changes.
5. Return to the manager and record departure. The original reports remain in the inbox as resolved history.

### Capacity and stock rules

Proposals affect only the coordinator preview. Available beds in an open shelter equal capacity less external occupancy, external reservations, safety buffer, confirmed incoming people and arrived people. The solver fixes both incoming and arrived groups. Arrival moves a group between these sets. Departure removes it from demand and retires its ID until reset. With ten beds and two external occupants, a group of three gives 8 → 5 → 5 → 8 free beds through reservation, arrival and departure.

Closure with people on site is blocked for human review. Bed changes with arrivals require explicit review and must fit all fixed groups. No automatic relocation occurs.

Stock is fictional. With `n` equal to the first character code of the shelter ID, starting counts are `2 + n % 3` blankets, `3 + n % 2` meals and `1 + n % 2` first-aid kits. Only manual edits change quantities (whole numbers from 0 to 10,000). One blanket and one meal per incoming person is an illustrative planning assumption without field validation. Kits are inventory only. Shortages never affect allocation. One active issue per shelter can be raised, acknowledged and resolved locally.

### Coordinator controls

**Reset** and scenario changes ask before clearing edits, decisions, placements and activity. Refreshing clears them immediately. On **Allocation**, collapse the list to expand the map or switch between **List** and **Map** on a narrow screen. Select a location to open its details. Close the inspector with the × button or Escape.

Before running a plan, only confirmed placements count as accommodated. Beds free excludes occupancy, reservations, buffers and placements in the displayed plan. Average straight-line distance divides person-metres by accommodated people. Open the plan status for totals and solver details. Solid lines show the current placements. Dashed amber lines show changed placements in a **Why this shelter?** comparison.

1. Start with **Nine beds, nine people**. Inspect a group or shelter on the map or in the list. The [original synthetic fixture](data/delhi.json) and [preset definitions](backend/simulation.py) are loaded at API startup.
2. Run **Nearest First**. Groups arrive in file order, breaking equal distance ties by shelter ID. In this order, 7 people fit and G3 needs review. Four of the six possible orders fit everyone.
3. Run **Optimize**. CP-SAT proves that 9 people fit and then minimizes person-distance at that coverage. Each distance is a Haversine estimate rounded to metres (Earth radius 6,371 km) before multiplying by group size. The totals are 10,709 person-metres for the supplied greedy order and 9,097 for the optimum.
4. Select G1 and click **Why this shelter?** to force the other compatible shelter and solve again. Requiring Shelter A lowers the maximum to 7. The displayed plan stays unchanged. **Reset** restores the selected preset. Switching presets or refreshing the page discards local changes.

### Edit and compare

- Use **Add** beside **Groups** or **Shelters** to add a fictional record. Select a record to edit its fields. Pick coordinates from the basemap or enter latitude and longitude. Change arrival order by editing a group's position. Use the fit control for points added outside the current map view.
- Choose **One bed short** and run **Where would one more bed help?**. The independent baseline places 7 people. The footer continues to show your current plan. A and B can each place 9 with an extra bed, at 9,097 and 16,179 person-metres respectively. **Add bed at A** or **Add bed at B** changes only that shelter's capacity and clears the proposal. Confirmed placements remain. Run **Optimize** to generate a new proposal.
- Choose **Accessibility constraint**. Only A has step-free access. G2 and G3 need it. Compare the arrival-order baseline with the optimized plan.
- Choose **Sudden shelter closure**, run **Optimize**, then **Confirm placements**. Select A and click **Close shelter**. G1 stays confirmed at B. The revised plan proposes moving G2 and G3 to C. Review the changes before confirming. Select the closed shelter to reopen it.

Available beds equal capacity less existing occupancy, reservations and safety buffer, or zero when closed. Inconsistent counts are rejected. Confirmations constrain placements and consume capacity only once. Enter occupancy excluding the simulation groups. An edit conflicting with a confirmation is rejected for review. **Release incoming** removes unarrived reservations only. Saved edits clear old proposals and explanations.

Each solver stage has a one-second budget. Only proven maximum coverage enables the distance stage. If a stage times out, the best independently validated plan so far is retained, including an eligible greedy fallback. Status is reported for each stage. Bed analysis runs sequentially under a shared three-second solver budget. A trial can also retain the original plan because increasing capacity keeps it feasible. If a proof is missing, the comparison shows the best known outcomes without a proven recommendation. Rendering, validation and fallback work can add time outside the solver budget.

### Optional Gemini draft

In **Reports → New report**, type a synthetic observation in English, Hindi or Hinglish. Only check the fictional-data consent box and press **Analyze report** if the text can be sent to Google. Review AI labels, resolve uncertain counts, pick or enter coordinates and confirm. The new report enters duplicate review as pending. Manual entry works without Gemini.

The backend reads `GEMINI_API_KEY` and `GEMINI_MODEL` (exactly `gemini-3.5-flash-lite`) at inference time from the process environment or ignored `backend/.env`. Never use Vite variables for credentials. Set `$env:SANJEEVANI_AI = 'off'` before starting Python to disable inference. See [AI extraction and live checks](docs/ai-extraction.md).

### Review duplicate reports

Choose **Duplicate reports**. The [fictional observations](data/reports.json) are independent of the training generator. Their reported sizes sum to 16. Two already verified incidents account for seven people. Pending and deferred reports remain in the queue without adding demand.

1. Open **Reports** and select R2. Use **Compare with** to switch candidates. R1 and R2 describe one group. R3 is a different nearby group that the model also flags.
2. Under **Coordinator decision**, link R2 to I1. Resolve its size as four and step-free access as No. Defer R4 while its conflicting size and access requirement remain uncertain. Open **Allocation** and run **Optimize**. All seven verified people fit.
3. To simulate a counting error, reset the preset, select R2 and **Keep separate** with four people and step-free access No. Optimize again. Demand rises to 11 and the intact-group constraint leaves three people unassigned, including the genuinely distinct group.
4. Reset to restore the demo. In any scenario, open **Reports** and use **New report** to enter an observation. Use only fictional text and locations. Never enter personal information.

The review score only prioritizes candidates. Linking keeps the source reports and requires an explicit verified size and access choice. Existing scenario groups also count as verified incidents. Approved changes to verified demand invalidate allocation results. Review history is local to the current tab and is discarded on reset, refresh or scenario switch.

See [ML evaluation and reproduction](docs/ml-evaluation.md) for the validation thresholds, held-out performance, failure cases and offline training command. The local API uses the supplied JSON model without retraining.

## Local API

The stateless demo accepts JSON bodies up to 8 KiB for allocation and extraction and 24 KiB for report queue operations. A 15-report snapshot with full-length Devanagari text and landmarks measured 12,885 bytes in compact UTF-8 JSON. Report queues allow 15 reports, with at most 14 comparisons per request. Descriptions are limited to 160 characters and landmarks to 48.

| Method | Path | Input |
| --- | --- | --- |
| GET | /api/health | None |
| GET | /api/scenario | Original scenario |
| GET | /api/presets | Four synthetic scenarios |
| GET | /api/reports/demo | Two verified incidents and four synthetic observations |
| POST | /api/reports/extract | Only `synthetic: true` and `text`. Returns a draft or manual fallback |
| POST | /api/reports/add | Snapshot, reports and a pending report to save and analyze |
| POST | /api/reports/analyze | Snapshot, reports and unresolved report ID |
| POST | /api/reports/review | Snapshot, reports, report ID and explicit decision |
| POST | /api/scenario | Validate a snapshot and recalculate distances and confirmed totals |
| POST | /api/confirm | Snapshot and complete `assignments` |
| POST | /api/stay | Snapshot, `shelter`, `group` and `action` of `arrive` or `depart` |
| POST | /api/shelter | Current snapshot, revised `shelter` record and boolean `reviewed` |
| POST | /api/close | Snapshot, `shelter` ID and optional previous `assignments` |
| POST | /api/marginal | Snapshot for the one-bed analysis |
| POST | /api/greedy | `{}` |
| POST | /api/optimize | `{}` |
| POST | /api/counterfactual | `{"group":"G1","shelter":"A","assignments":[["G1","B"],["G2","A"],["G3","A"]]}` |

Standalone calculation requests can include `scenario`. Include `groups` in arrival order, `shelters`, `confirmed` and `arrived` (disjoint lists of group and shelter ID pairs), and `departed` (up to 256 retired IDs). Missing lifecycle lists default to empty. Exclude computed distances and totals. The examples without `scenario` default to the original fixture. Use a complete assignment list for comparisons and confirmations, with JSON `null` for an unassigned group. The server validates constraints and recomputes totals from the submitted records. Standalone calculations validate the submitted snapshot. Shared sessions send revision-bound commands to the server using a scoped invitation.

Report queue operations (add, analyze, review) require `scenario` and `reports`. Add uses `report`, analyze uses `id`, and review uses `id` and `decision`. A decision is either `{"action":"defer"}` or an explicit resolution such as `{"action":"link","incident":"I1","size":4,"needs_access":false}`. Use `separate` with a new incident ID to verify a distinct group.

Snapshots allow up to 64 groups and 32 shelters, subject to the applicable request limit including assignments. Counts are integers up to 10,000. A shelter at that maximum cannot receive a simulated bed. IDs are unique across records. Coordinates are latitude and longitude in degrees, converted to longitude first for MapLibre.

## Dependencies and credits

The frontend uses React, Vite, TypeScript, Tailwind CSS, Lucide React, Motion and MapLibre GL JS. The map defaults to Positron. The layers button switches to Liberty for additional street detail. Both use [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). They require network access and WebGL. A schematic and selectable lists remain available without the basemap. The Python environment includes Google OR-Tools, NumPy, scikit-learn and pytest. The frontend lockfile and the Windows Python requirements pin resolved versions.

## Simulation workflow

1. A citizen submits a fictional report. The coordinator reviews possible duplicates before counting demand.
2. The coordinator compares nearest-first assignments with a plan that maximizes accommodation and then minimizes total person-distance.
3. The coordinator can try a different assignment, inspect the trade-off and approve a plan.
4. When shelter availability changes, the coordinator can review affected groups and recompute a plan.

## AWS deployment preparation

The [deployment guide](docs/deployment.md) covers the HTTP API v2 Lambda handler, hash-pinned Linux ZIP build, permissions, verification and the original deployment design. Local adapter tests run in the normal Python suite. The operator passed all 15 checks in one [private Lambda smoke batch](docs/AWS_CONTEXT.md#verified-private-batch) on synthetic fixtures. The [HTTP API guide](docs/HTTP_API.md) covers read-only planning, operator deployment, verification and cleanup. The owner reported 21 successful HTTP checks and verified optimization on Amplify. See [manual hosting updates](docs/deployment.md#amplify-hosting) and the [shared-session proposal](docs/P06_4.md).

Leave `VITE_API_BASE_URL` unset for the local Vite proxy and optional local extraction. To test the verified cloud API, set this public variable to its root HTTPS Mumbai API Gateway origin before starting Vite or building. Cloud reporting is manual. Standalone mode stays in the current tab. Invited participants share a fictional session for 24 hours. Gemini remains disabled on Lambda.

## Scope

This is a simulation using synthetic operational data. It cannot verify shelter availability, arrange transport or contact emergency services. Map connections represent straight-line distances.

## Development assistance

ChatGPT and Codex are used for planning, development and review.
