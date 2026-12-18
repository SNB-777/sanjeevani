# SANJEEVANI

**Nine people need shelter. Nine beds are available. How can two people still be left without a place?**

Imagine a cold night in Delhi. One shelter has five free beds and another has four. Three groups of four, three and two people arrive in that order. All prefer the first shelter, and each group needs to stay together.

If the group of four takes the nearest shelter, the group of three takes the second. Each shelter now has one free bed. The last two people cannot stay together. Sending the first group to the four-bed shelter leaves exactly five beds together for the other two groups.

This fictional example illustrates why the order of decisions matters. Other arrival orders can also produce a complete placement.

## Project status

The local coordinator simulation for AWS Winter Hacks 2026 compares two allocation methods on a fictional Delhi scenario. There are no live shelter records or approved placements.

## Local setup

Use Windows PowerShell 5.1 from the repository root. This setup was prepared with Node.js 24.12.0, npm 11.6.2 and Python 3.13.1 on Windows x64. Create the virtual environment only if it is missing.

```powershell
if (-not (Test-Path .\.venv\Scripts\python.exe)) { py -3.13 -m venv .venv }
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m pytest -q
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

1. Inspect a group or shelter on the map or in the list. All records come from [the synthetic fixture](data/delhi.json), read once at API startup.
2. Run **Nearest First**. Groups arrive in file order, breaking equal distance ties by shelter ID. In this order, 7 people fit and G3 needs review. Four of the six possible orders fit everyone.
3. Run **Optimize**. CP-SAT proves that 9 people fit and then minimizes person-distance at that coverage. Each distance is a Haversine estimate rounded to metres (Earth radius 6,371 km) before multiplying by group size. The totals are 10,709 person-metres for the supplied greedy order and 9,097 for the optimum.
4. Select G1 and click **Why this shelter?** to force the other compatible shelter and solve again. Requiring Shelter A lowers the maximum to 7. The displayed plan stays unchanged. **Reset** reloads the original scenario.

Each solver stage has a one-second budget. Only proven maximum coverage enables the distance stage. If a stage times out, the best independently validated plan so far is retained, including an eligible greedy fallback. Status is reported for each stage.

## Local API

The stateless demo accepts JSON bodies up to 8 KiB. The HTTP adapter is separate from the optimizer.

| Method | Path | Input |
| --- | --- | --- |
| GET | /api/health | None |
| GET | /api/scenario | None |
| POST | /api/greedy | `{}` |
| POST | /api/optimize | `{}` |
| POST | /api/counterfactual | `{"group":"G1","shelter":"A","assignments":[["G1","B"],["G2","A"],["G3","A"]]}` |

Use the current plan's complete assignments for a comparison. An unassigned shelter is JSON `null`. Restart the API and reset the page after changing the fixture.

## Dependencies and credits

The frontend uses React, Vite, TypeScript, Tailwind CSS, Lucide React, Motion and MapLibre GL JS. The Liberty basemap uses [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). It requires network access and WebGL. A schematic and selectable lists remain available without the basemap. The Python environment includes Google OR-Tools, NumPy, scikit-learn and pytest. The frontend lockfile and the Windows Python requirements pin resolved versions.

## Planned workflow

1. A volunteer submits a fictional report. The coordinator reviews possible duplicates before counting demand.
2. The coordinator compares nearest-first assignments with a plan that maximizes accommodation and then minimizes total person-distance.
3. The coordinator can try a different assignment, inspect the trade-off and approve a plan.
4. When shelter availability changes, the coordinator can review affected groups and recompute a plan.

## Planned implementation

A React and TypeScript map interface will call a Python optimizer through API Gateway and AWS Lambda. DynamoDB will store versioned simulation state so an outdated plan cannot silently overwrite a shelter update.

## Scope

This is a simulation using synthetic operational data. It cannot verify shelter availability, arrange transport or contact emergency services. Map connections represent straight-line distances.

## Development assistance

ChatGPT and Codex are used for planning, development and review.
