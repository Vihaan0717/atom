---
name: cove-crag-verification
description: Chain-of-Verification (CoVe) and Corrective RAG (CRAG) anti-hallucination protocols with strict source provenance for Research (Agent 03), Analyst (Agent 05), and Auditor (Agent 06).
---

# Anti-Hallucination Verification (CoVe + CRAG + Self-RAG)

## Target Agents
- **03 Research**, **05 Analyst**, **06 Auditor**

## 1. Corrective RAG (CRAG) Retrieval Triage
Grounded in **Corrective RAG** (Yan et al.) and **Self-RAG** (Asai et al.):
- **Score retrieved evidence**: Tag each retrieved chunk/source as `CORRECT`, `AMBIGUOUS`, or `INCORRECT` relative to the query.
- **Trigger query rewrite / web verification** when local memory confidence is `AMBIGUOUS` or `INCORRECT`.
- **Never treat missing data as positive evidence**: Explicitly report uncertainty and unanswered questions.

## 2. Chain-of-Verification (CoVe) Workflow
Grounded in **Chain-of-Verification** (Dhuliawala et al.):
1. **Draft**: Produce an initial structured claim set with source citations.
2. **Plan Verification Questions**: Derive specific factual check questions (dates, URLs, sample sizes, constraints, costs).
3. **Independent Verification Pass**: Answer each check question in isolation from the original draft to prevent confirmation bias.
4. **Synthesize Verified Output**: Strip or downgrade unsupported claims and preserve provenance (`taskId`, `runId`, URL, retrieval date).

## 3. Auditor Enforcement Rules
- [ ] Unsupported numerical statistics or fabricated testimonials are flagged and rejected.
- [ ] Illustrative/synthetic test figures remain explicitly labeled as non-authoritative.
- [ ] Dependent agents receive persisted artifact references, not unverified paraphrases.
