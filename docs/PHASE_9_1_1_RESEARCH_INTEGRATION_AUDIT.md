# AEGIS 3.0 — Phase 9.1.1 Research Integration Audit

- **OpenAlexAdapter & CrossrefAdapter**: Implemented in `src/core/researchProviders.ts` using official REST endpoints (`api.openalex.org`, `api.crossref.org` with descriptive `User-Agent`).
- **Deduplication**: `deduplicatePapers()` deduplicates across providers by normalized DOI and normalized title.
- **Classification**: Distinguishes `PEER_REVIEWED_CONFIRMED`, `PREPRINT`, `TECHNICAL_REPORT`, `UNKNOWN`, and `ABSTRACT_ONLY_ANALYSIS` vs `FULL_TEXT_ANALYSIS`.
