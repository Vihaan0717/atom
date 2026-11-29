# AI Research Paper & Technical Source Ledger (CAP-01)

**Access Date**: 2026-11-29  
**Epistemic Honesty Note**: Consistent with `AEGIS_3_Master_Research_and_Capability_Expansion_Prompt.md`, sources marked `SNIPPET_ONLY` were inspected via web search summaries/abstracts rather than full PDF text. Full-text experiments must validate gains inside AEGIS's own golden suite before claiming deployment readiness.

## 1. Research Ledger

| Topic | Source & Year | URL | Inspection Depth | Evidence Grade | AEGIS Target Capability |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ReAct** | Yao et al., *Synergizing Reasoning and Acting* (2022) | `https://arxiv.org/abs/2210.03629` | Abstract / Brief | Peer-reviewed / Replicated | Interleaved reasoning + tool execution (`react-tool-verify`) |
| **Toolformer** | Schick et al. (2023) | `https://arxiv.org/abs/2302.04761` | Abstract / Brief | Peer-reviewed | Selective tool invocation (`ToolRegistry`) |
| **Reflexion** | Shinn et al. (2023) | `https://arxiv.org/abs/2303.11366` | Abstract / Brief | Peer-reviewed | Episodic failure reflection (`FailureMemoryService`) |
| **Voyager** | Wang et al. (2023) | `https://arxiv.org/abs/2305.16291` | Snippet / Brief | Peer-reviewed | Curated executable/procedural skill library (`JarvisSkillRouter`) |
| **SWE-agent / ACI** | Yang et al. (2024) | `https://arxiv.org/abs/2405.15793` | Snippet / Brief | Peer-reviewed | Line-scoped reads & clean diff tools for **04 Developer** |
| **Self-RAG** | Asai et al. (2023) | `https://arxiv.org/abs/2310.11511` | Snippet | Peer-reviewed | On-demand retrieval + critique tokens (`cove-crag-verification`) |
| **Corrective RAG (CRAG)** | Yan et al. (2024) | `https://arxiv.org/abs/2401.15884` | Snippet / Brief | Peer-reviewed | Retrieval confidence scoring & fallback search (`03 Research`) |
| **Chain-of-Verification (CoVe)** | Dhuliawala et al. (2023) | `https://arxiv.org/abs/2309.11495` | Snippet | Research Preprint | Independent verification Q&A before final output (`06 Auditor`) |
| **GraphRAG** | Microsoft Research (2024) | `https://arxiv.org/abs/2404.16130` | Snippet | Technical Report | Entity-relationship linking for cross-document synthesis (`08 Memory`) |
| **Lost in the Middle** | Liu et al. (2024) | `https://arxiv.org/abs/2307.03172` | Brief Summary | Peer-reviewed (TACL) | Avoid stuffing prompts; place high-priority evidence at boundaries |
| **RAGAS / ARES** | Es et al. (2023) / Saad-Falcon et al. (2023) | `https://arxiv.org/abs/2309.15217`, `2311.09476` | Brief Summary | Peer-reviewed / Preprint | Context relevance, faithfulness, answer relevance metrics |
| **FrugalGPT / RouteLLM** | Chen et al. (2023) / Ong et al. (2024) | `https://arxiv.org/abs/2305.05176`, `2406.18665` | Brief Summary | Preprint / Conference | Tiered cheap-to-strong model routing + quality/cost tradeoff |
| **Speculative Decoding** | Leviathan et al. (2023) | `https://arxiv.org/abs/2211.17192` | Snippet | Peer-reviewed | Draft-verify speedup background reference (`zero-cost-cloud-sandbox`) |
| **LoRA / QLoRA / DPO** | Hu et al. (2021), Dettmers et al. (2023), Rafailov et al. (2023) | Via NeurIPS/ICLR/arXiv search | Snippet | Peer-reviewed | Future offline fine-tuning curriculum only (separate ML phase) |
| **OSWorld / WebArena / OS-Atlas / ScreenSpot** | 2024–2025 VLM GUI Benchmarks | `https://arxiv.org/abs/2404.07972`, etc. | Snippet / Brief | Peer-reviewed / Benchmark | Visual grounding limits & screenshot+DOM pairing (`visual-ui-critic`) |
| **Hallucination Surveys** | Survey (2025), Lifecycle Survey (2026) | `https://arxiv.org/abs/2509.18970`, `2608.26168` | Brief Reference | Cited Preprints (unverified full text) | Stage-separated mitigations across research, RAG, tools, verification |

## 2. Official Product & Standards Registry (Accessed 2026-11-29)
- Anthropic Agent Skills & Engineering: `https://github.com/anthropics/skills`, `https://www.anthropic.com/research/building-effective-agents`
- Claude Code Docs: `https://code.claude.com/docs/en/skills`, `sub-agents`, `hooks-guide`
- Antigravity Docs: `https://antigravity.google/docs/skills/`, `subagents/`, `browser`
- Lovable & Cursor Docs: `https://docs.lovable.dev/features/browser-testing`, `https://cursor.com/docs/agent/tools/browser`
- Standards: W3C WCAG 2.2 (`https://www.w3.org/TR/WCAG22/`), NN/g 10 Heuristics (`https://www.nngroup.com/articles/ten-usability-heuristics/`), OWASP LLM Top 10, OWASP ASVS, Playwright Snapshots (`https://playwright.dev/docs/test-snapshots`).
- Community Signal (Non-Scientific): Reddit `r/ClaudeCode/comments/1xiflaw/` (design taste vs generic AI output).
