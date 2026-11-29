# CAP-05 — Independent UI Quality Gate Design

## 1. Architecture
- **Deterministic Evaluator (`src/core/uiQualityEvaluator.ts`)**: Consumes real browser observations (`url`, `title`, `viewport`, `domMetrics`, `consoleErrors`, `networkErrors`, `accessibilitySummary`) and token/contrast pairs, producing typed `UiQualityFinding[]` and `UiQualityReport`.
- **Bounded Correction Loop**: Maximum 2 iterations; stops on zero remaining `blocker`/`high` findings, no measurable improvement, or repeated identical defect.
- **Subjective Heuristic Review**: Explicitly separated from deterministic pass/fail metrics and labeled as reviewer estimate.
