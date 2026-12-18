# SANJEEVANI

**Nine people need shelter. Nine beds are available. How can two people still be left without a place?**

Imagine a cold night in Delhi. One shelter has five free beds and another has four. Three groups of four, three and two people arrive in that order. All prefer the first shelter, and each group needs to stay together.

If the group of four takes the nearest shelter, the group of three takes the second. Each shelter now has one free bed. The last two people cannot stay together. Sending the first group to the four-bed shelter leaves exactly five beds together for the other two groups.

This fictional example illustrates why the order of decisions matters. Other arrival orders can also produce a complete placement.

## Project status

Initial project setup for AWS Winter Hacks 2026. The application is in development. This repository does not yet contain a runnable service.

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
