# AEGIS Adaptive Core A3 — Experience & Learning Architecture

### 1. Conceptual Framework & Research Foundations

The AEGIS experience-to-learning loop draws directly upon established agent reflection and memory literature:
1. **Reflexion (Shinn et al., NeurIPS 2023)**:
   - Verbal reinforcement without weight updates.
   - Feedback from environment failures is distilled into structured episodic memory.
   - AEGIS distinction: Reflections are not taken as ground truth; they are treated as hypotheses until verified against concrete test or observation evidence.
2. **Voyager (Wang et al., TMLR 2024)**:
   - Expanding library of verified executable skills and procedural memory.
   - Automatic curriculum guided by feedback loops.
   - AEGIS distinction: Skills proposed from task success cannot auto-activate; they must pass CAP-02 static AST scanning, hash binding, and owner approval.
3. **Generative Agents (Park et al., UIST 2023)**:
   - Memory stream with recency, importance, and relevance weighting.
   - Hierarchical synthesis of memories into higher-level insights.
4. **LoCoMo & LongMemEval (2024)**:
   - Formal evaluation datasets for long-term memory retrieval, temporal validity, and resistance to distraction or contradiction.

---

### 2. Core Components

1. **`LearningProposalEngine` (`src/core/learningProposalEngine.ts`)**:
   - Pure functional and stateful pipeline coordinating normalization, redaction, pattern extraction, deduplication, and lifecycle transitions.
2. **`RedactionFilter`**:
   - Scrubs API keys (`AIza...`, `sk-...`, `Bearer ...`), passwords, JWT tokens, connection strings, personal phone numbers (`+91...`), and `.env` variables before any persistence or reflection.
3. **`D1LearningRepository` (`src/core/learningRepositories.ts`)**:
   - Persistent D1 / SQLite storage for experience events, structured proposals, contradiction linkages, and draft eval cases.
4. **`Runtime Learning Hook` (`src/core/agentRuntimeCoordinator.ts`)**:
   - Asynchronous, non-blocking post-task execution hook. Task failure or completion never fails or hangs due to learning pipeline exceptions.
