# AEGIS 3.0 — Live Audit Baseline

- **Date**: 2026-11-29
- **OS**: Windows
- **Node / npm / Wrangler**: `v26.13.0` / `11.20.0` / `4.169.1`
- **Git Branch & Commit**: `master` at `7190fdc` (dirty working tree with CAP-03 and CAP-04 changes preserved)
- **Wrangler Config (`wrangler.toml`)**: `D1` binding `DB` (`aegis-db`), local-only, no `remote: true`.
- **Frontend Entry**: `src/App.tsx` (13 nav tabs: `jarvis`, `swarm`, `workflows`, `tasks`, `agents`, `comms`, `growth`, `research`, `skills`, `engineering`, `browser`, `personal`, `security`).
- **Existing Services**: `http://localhost:5173/` (AEGIS UI), `http://127.0.0.1:8787` (owner Worker). Audit uses isolated Worker `127.0.0.1:8790` + disposable D1 `.wrangler/live-audit-d1`.
