[![SANJEEVANI — An illustrated Delhi winter night and a lit shelter](docs/media/winter.jpg)](https://main.d1n3cen9ozh3xq.amplifyapp.com/)

# SANJEEVANI

**Winter shelter planning for Delhi** · AWS Winter Hacks 2026

[**TRY THE LIVE DEMO ↗**](https://main.d1n3cen9ozh3xq.amplifyapp.com/) · Select **Start guided demo** or **Explore city scale**. No sign-in required.

## Keep groups together

Two shelters each have one bed left. A pair needs to stay together. Can a different assignment make room for both?

![Moving the group of four to B lets groups of three and two share A. The plan improves from seven to nine people.](docs/media/Nine-beds.gif)

| Simulation | Nearest | Plan | Gain |
|---|---:|---:|---:|
| Guided | 7 | **9 / 9** | **+2** |
| Step-free | 4 | **9 / 9** | **+5** |
| Delhi · 40 groups, 12 shelters | 149 | **158 / 160** | **+9** |

These are proposed placements. The first two results are optimal. The Delhi result is from one timed run. **Results vary** and maximum coverage remains unproven.

## From report to arrival

- **Citizen** — Report a group’s location and needs in English or Hindi.
- **Coordinator** — Review possible duplicates flagged by machine learning, compare plans and confirm placements.
- **Shelter manager** — Record arrivals and flag shortages of blankets or meals.

## Delhi at city scale

**40 groups ? 12 shelters ? 159 usable beds.** The owner recorded 149 ? 158 on AWS. This separate local run placed **152 of 160**. Select a shelter to see its assigned groups.

[![Rohini shelter and its proposed placements on the Delhi map](docs/media/city.png)](docs/media/city.png)

## How the solver chooses

OR-Tools CP-SAT assigns each group to one compatible open shelter or leaves it waiting. Let $x_{gs}$ be 1 when group $g$ goes to shelter $s$, and 0 otherwise. Group size is $n_g$ and available beds are $b_s$.

$$
\sum_s x_{gs}\le 1,\qquad \sum_g n_g x_{gs}\le b_s
$$

**First maximize people placed.** Only after proving that maximum does the solver fix coverage and minimize straight-line person-metres using distances $d_{gs}$.

$$
\max \sum_{g,s} n_g x_{gs}
$$

$$
\min \sum_{g,s} n_g d_{gs} x_{gs}
$$

Try **G1 ? Why this shelter?** Forcing the group of four into A caps coverage at seven. Moving them to B leaves all five beds in A for the three and the pair.

## AWS architecture

[![Amplify serves React. API Gateway calls Lambda in Mumbai. DynamoDB checks the session version before accepting a reservation.](docs/media/AWS.png)](docs/media/AWS.png)

A shared update requires a matching revision and an unexpired session.

$$
v_{\rm submitted}=v_{\rm stored}\quad\land\quad t<t_{\rm expiry}
$$

In the [owner-verified test](docs/AWS_CONTEXT.md), two requests competed for three beds. One succeeded, one received **HTTP 409**, and retrying the winner created no duplicate. Invited roles poll for updates. Sessions expire after 24 hours. Public session creation is disabled. City mode is standalone.

<details>
<summary><strong>Technical evidence and documentation</strong></summary>

[Architecture](docs/ARCHITECTURE.md) ? [Deployment](docs/deployment.md) ? [Original app screen](docs/media/Delhi.png)

The duplicate model scored 0.6771 F1 against 0.6608 for rules on 2,791 held-out synthetic pairs. [Evaluation and limitations](docs/ml-evaluation.md)

</details>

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

Built solo by **Shrey Brahmbhatt** with ChatGPT and Codex assistance. The cover is AI-generated. The app illustration is original to this project. The comparison animation and architecture graphic were supplied by the project owner.

Maps use [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). React, Vite, Tailwind CSS and Motion use [MIT](https://opensource.org/license/mit). Lucide uses [ISC](https://opensource.org/license/isc). MapLibre GL JS, NumPy and scikit-learn use [BSD-3-Clause](https://opensource.org/license/bsd-3-clause). TypeScript and OR-Tools use [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0). Third-party licenses remain with their respective projects.
