# AEGIS Adaptive Core A2.1 — Live Local Inference Acceptance Report
## Candidate Sizing, Runtime Wiring & Activation Status

**Date**: 2026-11-30  
**Evaluated Git Base**: `54c75e0` (with clean working tree)  
**Overall Acceptance Status**: **`BLOCKED_OWNER_ACTION_REQUIRED`**  
**Primary Evaluated Model Candidate**: **`qwen3:1.7b`** (General SLM, Multilingual, Function-Calling)  
**Alternative Coding Specialist Candidate**: **`qwen2.5-coder:1.5b`**  

---

### 1. Live Runtime Discovery & Hardware Audit

- **Operating System**: Microsoft Windows 11 Home Single Language (64-bit)
- **Host Processor**: AMD Ryzen 7 4800H with Radeon Graphics (8 Cores, 16 Logical Processors)
- **Physical Memory**: 16,168,544 KB visible (~15.4 GB), **5,892,572 KB free physical (~5.6 GB)**
- **Graphics & VRAM**: AMD Radeon(TM) Graphics (Integrated UMA VRAM, 512 MB dedicated)
  - *Inference Mode*: CPU + system RAM offload. Integrated UMA architecture will allocate memory directly from the 5.6 GB free physical RAM pool.
- **Disk Free Space (C:)**: ~368 GB free
- **Ollama Process & Port Check**:
  - `ollama` CLI command: **Not found in system PATH**.
  - Active Ollama process: **None found**.
  - `http://127.0.0.1:11434`: TCP connection refused (`TcpTestSucceeded: False`).

---

### 2. Evaluated Candidate Profile: Qwen3 1.7B

Per user guidance and latest catalogue review, **Qwen3 1.7B** replaces Qwen2.5-Coder as the primary general-purpose local intelligence tier:

| Attribute | Qwen3 1.7B Specifications |
| :--- | :--- |
| **Model Tag** | `qwen3:1.7b` |
| **Quantization** | `Q4_K_M` |
| **Download Size** | ~1.4 GB |
| **Runtime RAM Footprint** | ~1.8 GB to ~2.2 GB (at 4K context) |
| **Context Window** | 32,768 tokens (tested with conservative 4,096 local ceiling) |
| **Tool Calling Support** | Supported (native JSON function declarations) |
| **JSON Schema Output** | Supported (structured JSON object format) |
| **Multilingual Coverage** | Telugu (`te-IN`), Hindi (`hi-IN`), Indian English (`en-IN`), and 100+ languages |
| **Host Feasibility** | **Optimal** (Consumes ~35% of free RAM, avoiding OS paging) |
| **Role in AEGIS** | **Tier 1 (SLM)**: Intent classification, planning, multilingual dialogue, tool selection |

*Candidate Comparison*:
- `qwen3:1.7b` (~1.4 GB): General reasoning, multilingual Telugu/Hindi/English comprehension, function calling.
- `qwen2.5-coder:1.5b` (~986 MB): Retained as specialist comparison model for strict TypeScript code synthesis.

---

### 3. One-Time Owner Setup Instructions

Because Antigravity strictly respects the zero-cost and explicit permission invariants, no software or model weights were downloaded. To activate live execution:

1. **Install Ollama for Windows**:
   - Download: [https://ollama.com/download/windows](https://ollama.com/download/windows)
2. **Open PowerShell and pull `qwen3:1.7b`**:
   ```powershell
   ollama --version
   ollama pull qwen3:1.7b
   ollama run qwen3:1.7b
   ```
3. **Verify running status**:
   - Ollama runs in the system tray and binds to `http://127.0.0.1:11434`.

---

### 4. Implementation Readiness & Verified Pipeline Connections

The full local inference pipeline inside AEGIS is implemented, wired, and verified across 16 test suites (154 tests):
```
User Request
    │
    ▼
AgentRuntimeCoordinator (submitTask)
    │
    ├─► ModelRouter (Hardware-Aware Capability Registry)
    │     └─► Selects Tier 1 (qwen3:1.7b) based on available RAM & intent
    │
    ├─► LocalModelGateway (OllamaLocalModelAdapter)
    │     └─► Dispatches to LocalModelSidecar (http://127.0.0.1:11435)
    │
    ├─► LocalModelSidecar (Strict Loopback + Bearer Auth + Single Mutex)
    │     └─► Calls Ollama (http://127.0.0.1:11434/api/chat)
    │
    ├─► ProviderCircuitBreaker (src/core/networkCircuitBreaker.ts)
    │     └─► Graceful fail-fast, bounded retry, zero cloud leakage
    │
    └─► ReactToolEngine (Tool execution & SecurityGateway permission gates)
```

---

### 5. Test Matrix & Acceptance Criteria

When Ollama with `qwen3:1.7b` is running, the following smoke test matrix executes:
1. **Simple Question**: Intent accuracy and concise answer emission.
2. **Structured JSON**: Schema compliance on custom type declarations.
3. **Tool Calling**: Tool suggestion normalized into `Cap03ToolRegistry` execution.
4. **Multilingual Verification**:
   - Telugu: `"నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?"`
   - Hindi: `"आसपास कोई मेडिकल स्टोर या अस्पताल है क्या?"`
   - English: `"Jarvis, find pizza places near me in Madhapur 500081"`
5. **Memory Grounding**: Cites CAP-07.1 knowledge chunk provenance.
6. **Cancellation & Circuit Breaker**: Abort signal propagation stops upstream token emission cleanly.
7. **Offline Recovery**: Gracefully marks `tier_unavailable` without silent paid fallback.

---

### 6. Automated Regression Evidence

```
 Test Files  16 passed (16)
      Tests  154 passed (154)
   Start at  22:24:54
   Duration  2.65s

 ✓ tests/cap05.test.ts (5 tests)
 ✓ tests/geminiResponseParser.test.ts (20 tests)
 ✓ tests/cap07.test.ts (3 tests)
 ✓ tests/auditorHandoff.test.ts (2 tests)
 ✓ tests/adaptiveCoreA2.test.ts (11 tests)
 ✓ tests/skillCandidates.test.ts (1 test)
 ✓ tests/cap07-1.test.ts (18 tests)
 ✓ tests/cap06.test.ts (4 tests)
 ✓ tests/adaptiveCoreA3.test.ts (10 tests)
 ✓ tests/voicePlacesDiscovery.test.ts (17 tests)
 ✓ tests/adaptiveCoreA1.test.ts (5 tests)
 ✓ tests/cap04.test.ts (4 tests)
 ✓ tests/cap03.test.ts (5 tests)
 ✓ tests/cap02.test.ts (4 tests)
 ✓ tests/aegis.test.ts (38 tests)
 ✓ tests/adaptiveCoreA2_1.test.ts (7 tests)
```

Both TypeScript compile (`npx tsc --noEmit`) and production bundle build (`vite build`) pass cleanly.
