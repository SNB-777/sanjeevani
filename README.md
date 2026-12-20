# SANJEEVANI

[![SANJEEVANI. Nine beds. One cold night. A fictional Delhi winter shelter simulation.](docs/media/Delhi.png)](https://main.d1n3cen9ozh3xq.amplifyapp.com/)

**[Open the live demo](https://main.d1n3cen9ozh3xq.amplifyapp.com/)** · [Run locally](#run-locally) · [Architecture](docs/ARCHITECTURE.md) · [Technical guide](docs/GUIDE.md)

## Nine people. Nine beds. Why is a pair still waiting?

Shelter A has five beds. B has four. Three groups arrive in order, with four, three and two people. The first group takes A, the nearest shelter. The next fits only at B. **Each building has one bed left. The pair needs two together.**

Choose **Start guided demo → Try Optimize**. Watch what happens when the first four walk a little farther to B.

![Nearest First places seven. Moving four to B leaves A for the groups of three and two, so all nine fit.](docs/media/Nine-beds.gif)

Select **G1 → Why this shelter?** The solver tries the alternative. With G1 fixed at A, even the best possible plan places only seven.

| Owner-reported hosted run | Nearest First | Optimized plan | Additional people | Coverage proof |
| --- | ---: | ---: | ---: | --- |
| 3 groups · 2 shelters · 9 beds | 7 / 9 | 9 / 9 | **+2** | Optimal |
| 40 groups · 12 shelters · 159 usable beds | 149 / 160 | 158 / 160 | **+9** | Feasible, maximum unproven |

These counts are **proposed placements**. Choose **Explore city scale** to run the larger standalone scenario. The inputs are fixed. Time-limited results can vary.

## Follow one group

1. **Citizen** — describe a fictional group in English or Hindi, check the details and choose a location.
2. **Coordinator** — compare possible duplicate reports, decide which groups to count, then review and confirm placements. Confirmation reserves beds.
3. **Shelter manager** — mark a group as arrived. The coordinator sees the group move from incoming to on site without counting the same beds twice.

Try all roles in one tab. The standalone role switcher grants no authority and a refresh resets the simulation. Shared sessions use private role-specific invitations, poll for updates and expire after 24 hours. The hosted app has no public session creation. The owner verified phone-to-desktop updates and refresh persistence.

## How it works

**Allocation.** [OR-Tools CP-SAT](backend/allocation.py) keeps groups intact and respects available beds and step-free access. It first maximizes people placed. Only after proving that maximum does it minimize total person-metres. Distances are straight-line estimates. An independent validator checks assignments, and a timeout preserves the best valid plan found, including the greedy baseline.

**Human review.** A logistic model ranks possible duplicates. It cannot merge or discard reports. On 2,791 held-out synthetic pairs, F1 was 0.6771 for the model and 0.6608 for the rules. [Evaluation and limitations](docs/ml-evaluation.md)

**Shared state.** In an owner-reported AWS test, two groups competed for the last three beds. One reservation succeeded, the other received HTTP 409, and a retry created no duplicate booking. [Verification notes](docs/AWS_CONTEXT.md)

![Amplify serves React. API Gateway routes to Lambda in Mumbai. DynamoDB conditionally updates the session version to prevent double booking.](docs/media/AWS.png)

## Run locally

Use Python 3.13, Node.js 24 and Windows PowerShell from the repository root. No cloud account is needed. Leave `VITE_API_BASE_URL` unset.

**Terminal 1**

```powershell
if (-not (Test-Path .\.venv\Scripts\python.exe)) { py -3.13 -m venv .venv }
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
$env:SANJEEVANI_AI = 'off'
.\.venv\Scripts\python.exe -m backend.server
```

**Terminal 2**

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev
```

Open the URL Vite prints, usually `http://127.0.0.1:5173/`. [Tests, scenarios and API](docs/GUIDE.md) · [Local sharing](docs/P06_4A.md) · [Cloud sessions](docs/P06_4B.md)

## Scope and credits

Fictional Delhi simulation for AWS Winter Hacks 2026. No live availability, emergency response or field validation. Use synthetic details only. Gemini is off in production. The map needs WebGL and network access, with a schematic and list available offline.

Built solo by **Shrey Brahmbhatt** with ChatGPT and Codex assistance. The landing artwork is original to this project. The comparison animation and architecture graphic were supplied by the project owner.

Maps use [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). React, Vite, Tailwind CSS and Motion use [MIT](https://opensource.org/license/mit). Lucide uses [ISC](https://opensource.org/license/isc). MapLibre GL JS, NumPy and scikit-learn use [BSD-3-Clause](https://opensource.org/license/bsd-3-clause). TypeScript and OR-Tools use [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0). Third-party licenses remain with their respective projects.
