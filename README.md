# bubbles

**bubbles** is an open-source app and reusable component toolkit for turning recurring tasks into weighted bubbles—the most overdue or urgent item sits largest in the center, and everything else packs around it.

## Reusable Architecture

This repository is a TypeScript monorepo structured so the core pieces can be reused independently in other apps:

- **`packages/core` (`@bubbles/core`)** — Pure scoring engine that calculates each item's weight from elapsed interval share and optional importance, plus source-agnostic item and adapter interfaces.
- **`packages/view` (`@bubbles/view`)** — Reusable Vue 3 bubble-packing and rendering component: places the heaviest bubble in the center, packs up to 10 bubbles around it with widths proportional to weight (fewer when large bubbles crowd the canvas), and lists remaining items.
- **`packages/adapter-home-maintenance` (`@bubbles/adapter-home-maintenance`)** — Per-source adapter for home maintenance chores, mapping chores and their repeat schedules into `@bubbles/core` items.
- **`apps/api`** — Express + TypeScript backend with Google Sign-In restricted to the owner and Firestore persistence (with an in-memory store for local/test runs).
- **`apps/web`** — Vue 3 + TypeScript web app combining the reusable packages and Google Sign-In.

## Governance

User-observable behavior is governed by `constitution.md`. Every change follows the constitution workflow: spec amendment, rule-pinned red tests, green implementation, and verification.

## License

MIT
