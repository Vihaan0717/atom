# AEGIS Adaptive Core A2 — Hardware & Model Compatibility Report

**Environment**: Local Developer Environment (Windows 11)  
**Host Processor**: AMD Ryzen 7 4800H with Radeon Graphics (8 Cores, 16 Logical Processors)  
**Host Physical Memory**: 16,168,544 KB Total Visible (~15.4 GB), ~6,627,016 KB Free Physical (~6.3 GB)  
**Graphics / VRAM**: AMD Radeon(TM) Graphics (Integrated UMA VRAM)  
**Storage**: Drive C:\ NTFS  
**Ollama Installation Status**: Not installed or not in PATH (`BLOCKED_CONFIGURATION` for live execution)  

---

### 1. Hardware Sizing & Memory Budget Analysis

The AEGIS Adaptive Core prioritizes stability and responsiveness on commodity consumer hardware without dedicated high-capacity discrete GPUs.
- **System Memory Headroom**: 6.3 GB free out of 16 GB total.
- **Safe Single-Model Working Memory Limit**: **4.5 GB – 5.5 GB** maximum to avoid swapping or aggressive paging.
- **Concurrency Budget**: Capped strictly at **1 concurrent model generation** via `LocalModelSidecar` mutex lock.

---

### 2. Candidate Model Inventory & Compatibility Matrix

| Model Identifier | Parameter Family | Quantization | Context Window | RAM Footprint | Target Tier | Host Compatibility Status | Rationale |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `qwen2.5-coder:1.5b` | Qwen | Q4_K_M | 32,768 | ~1.2 GB | **Tier 1 (SLM)** | **Fully Compatible (Recommended)** | Fast token emission, supports native function calling & JSON schema. Fits within 20% of free RAM. |
| `qwen2.5:3b` | Qwen | Q4_K_M | 32,768 | ~2.2 GB | **Tier 1 (SLM)** | **Fully Compatible** | Strong multilingual & extraction capabilities across English, Hindi, and Telugu. |
| `qwen2.5-coder:7b` | Qwen | Q4_K_M | 32,768 | ~4.8 GB | **Tier 2 (Strong Local)** | **Supported (Conditional)** | Requires background application discipline to ensure 5 GB unfragmented RAM is available. |
| `llama-3.1:8b` | Llama | Q4_K_M | 8,192 | ~5.2 GB | **Tier 2 (Strong Local)** | **Borderline** | Higher memory footprint; acceptable if no browser processes occupy heavy RAM. |
| `qwen2.5-coder:14b` | Qwen | Q4_K_M | 32,768 | ~9.5 GB | Tier 2 | **INCOMPATIBLE** | Exceeds free physical RAM. Would cause extreme disk paging and OS freezes. |
| `qwen2.5:32b` / `70b` | Qwen/Llama | Q4_K_M | 32,768 | >20 GB | Tier 2/3 | **INCOMPATIBLE** | Far exceeds total physical RAM. Must be routed to Tier 3/4. |

---

### 3. Live Model Execution Policy

Because Ollama is not pre-installed in this environment:
1. Live local model inference is transparently classified as **`BLOCKED_CONFIGURATION`**.
2. No automated model downloads or background installations were executed (strictly upholding the ₹0 baseline and explicit owner consent invariant).
3. All sidecar endpoints, loopback authentication, concurrency rate limits, model capability evaluations, Tier 0 deterministic shortcuts, Tier 2 missing fallbacks, and Tier 4 human approval gates are 100% verified via automated integration and unit tests.
