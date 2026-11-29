# AEGIS 3.0 — CAP-04 Implementation Plan (Live Browser Observation & Visual QA)

**Date**: 2026-11-29  
**Baseline**: CAP-02 (`7190fdcaf34014ba6c4bd6c050190cbc5179e6b9`) + CAP-03 (`70/70` tests passing).

## 1. Environment & Topology
- **Cloudflare Worker Runtime**: Runs `BrowserAutomationPort` behind `Cap03ToolRegistry` + `SecurityGateway`. Cannot spawn Chromium directly inside Worker isolates.
- **Local Playwright Bridge**: `npx playwright` CLI `1.65.1` exists on host, while `playwright` npm package is not installed in `package.json` and Chrome `DevToolsActivePort` is absent. Therefore, `MockBrowserAutomationPort` provides deterministic CI/unit coverage, and `LocalPlaywrightBridgeAdapter` provides the loopback-authenticated HTTP bridge interface (reporting `unavailable` cleanly when no local Playwright bridge process is running).

## 2. Increments
- **CAP-04.1**: `BrowserAutomationPort`, `validateBrowserTargetUrl` (SSRF/scheme/private-IP/redirect guard), `MockBrowserAutomationPort`, `LocalPlaywrightBridgeAdapter`, `Cap04ArtifactStore`.
- **CAP-04.2**: `migrations/0008_cap04_browser_observation.sql` + `D1BrowserRepository` (`browser_sessions`, `browser_observations`, `browser_findings`, `browser_artifacts`).
- **CAP-04.3**: Register `browser.*` tools in `Cap03ToolRegistry` (read-only vs mutating owner-approval gates) + Worker routes (`/api/browser/sessions`, `/api/browser/artifacts/:id`).
- **CAP-04.4**: Structured Visual QA evaluator + bounded observe -> evaluate -> fix -> re-observe test lifecycle.
