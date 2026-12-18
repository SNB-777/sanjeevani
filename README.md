# SANJEEVANI

**Nine people need shelter. Nine beds are available. How can two people still be left without a place?**

Imagine a cold night in Delhi. One shelter has five free beds and another has four. Three groups of four, three and two people arrive in that order. All prefer the first shelter, and each group needs to stay together.

If the group of four takes the nearest shelter, the group of three takes the second. Each shelter now has one free bed. The last two people cannot stay together. Sending the first group to the four-bed shelter leaves exactly five beds together for the other two groups.

This fictional example illustrates why the order of decisions matters. Other arrival orders can also produce a complete placement.

## Project status

Initial project setup for AWS Winter Hacks 2026. The temporary frontend labels the simulation. The Python package has dependency smoke tests. There is no API, map or allocation workflow yet.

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
npm.cmd run dev
```

The build includes TypeScript checking. Open the local URL printed by Vite. Stop the server with Ctrl+C. No cloud credentials are needed.

The frontend uses React, Vite, TypeScript, Tailwind CSS and Lucide React. Motion and MapLibre GL JS are installed for later use. The Python environment includes Google OR-Tools, NumPy, scikit-learn and pytest. The frontend lockfile and the Windows Python requirements pin resolved versions.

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
