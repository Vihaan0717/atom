# AEGIS Agent Skill Catalog (CAP-02 Inventory)

**Updated**: 2026-11-29  
**Policy**: Never bulk-install unvetted community repositories. Every external or generated skill is untrusted until scanned by `SkillSecurityScanner`, hashed (SHA-256), and explicitly owner-approved.

## 1. Core Seeded Registry Skills (`src/core/skillRegistry.ts` — Active in Worker API)

| Skill ID | Owner Agent | Execution Type | Status |
| :--- | :--- | :--- | :--- |
| `jarvis.briefing` | `jarvis` | Deterministic + Inference | `active` |
| `commander.decompose` | `commander` | Deterministic | `active` |
| `research.verify_sources` | `research` | Verification | `active` |
| `auditor.security_review` | `auditor` | Audit | `active` |
| `automation.quota_guard` | `automation` | Deterministic | `active` |

## 2. Workspace Skills On Disk (`.agents/skills/*/SKILL.md`)

| Skill Name | Compatibility | Target Agents | Security Scan (`SkillSecurityScanner`) | SHA-256 Hash | Activation Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `aegis-vertical-slice` | `PORTABLE` | All Engineering | Pre-existing workspace skill | Workspace-local | Active in harness |
| `design-motion-engineering` | `PORTABLE` | `04 Developer` | Clean | `D7191ADF3257ADD81222A39AB7878CC3D407CEC1ABAEED177B9C1DDB0FCD8C66` | Doc-approved; **not yet in D1 Worker Registry** |
| `react-tool-verify` | `PORTABLE` | `04 Developer`, `07 Automation`, `02 Commander` | `CLEAN_FOR_REVIEW` (0 findings) | `946943C74D162E1C5DD665DA0EADBF1AA06BCBAF4AD7BD6C978B82B71F149CCB` | `pending_owner_approval` |
| `visual-ui-critic` | `PORTABLE` | `04 Developer`, `06 Auditor` | `CLEAN_FOR_REVIEW` (0 findings) | `53F6E80DB5CBF4CDEED0229875EE5A913A4541123488869BF14602D55D85D80E` | `pending_owner_approval` |
| `cove-crag-verification` | `PORTABLE` | `03 Research`, `05 Analyst`, `06 Auditor` | `CLEAN_FOR_REVIEW` (0 findings) | `452AF72FBB5C052A6D947ACFE82A7B550BC74D83B0564316CAEDA40EDCC99D29` | `pending_owner_approval` |
| `hybrid-memory-reflexion` | `PORTABLE` | `08 Memory`, `02 Commander`, `01 JARVIS` | `CLEAN_FOR_REVIEW` (0 findings) | `41773FE759C15797F115C7CE092CE3C9B2B17C701D04B4216148EC22414E198C` | `pending_owner_approval` |
| `zero-cost-cloud-sandbox` | `PORTABLE` | `02 Commander`, `04 Developer`, `07 Automation` | `CLEAN_FOR_REVIEW` (0 findings) | `A7B7665BE27CC1B5E37746DBC73D913988C92CD8EEB1C7A7DAD7FC90D348D403` | `pending_owner_approval` |

## 3. External Ecosystem Screening Decisions (Not Auto-Installed)

| External Skill / Repo | Source URL | Decision | Rationale |
| :--- | :--- | :--- | :--- |
| `anthropics/skills@frontend-design` | `https://github.com/anthropics/skills` | **ADAPT** (inspired `design-motion-engineering`) | High signal against generic "AI slop"; kept clean of Claude-only script hooks. |
| `anthropics/skills@web-artifacts-builder` | `https://github.com/anthropics/skills` | **DEFER** | Specific to single-file artifact bundling; AEGIS uses real multi-file Vite workspaces. |
| `nextlevelbuilder/ui-ux-pro-max-skill` | `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill` | **ADAPT_SELECTIVELY** | Good palette/font/UX patterns; external CLI binary/scripts deferred for security hygiene. |
| Vercel Agent Skills (`web-design-guidelines`, `agent-browser`) | `https://vercel.com/docs/agent-resources/skills` | **ADAPT** | Strong WCAG/React composition checks; Next.js-specific rules skipped where Vite/Worker applies. |
| `obra/superpowers` | `https://github.com/obra/superpowers` | **ADAPT** | TDD, debugging, verification-before-completion align with `react-tool-verify`. |
