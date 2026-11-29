---
name: zero-cost-cloud-sandbox
description: Zero-cost cloud-first execution architecture using ephemeral WebContainers, remote CI/sandbox runners, Cloudflare Workers/D1, and SLM edge patterns without local VMs for Commander (Agent 02), Developer (Agent 04), and Automation (Agent 07).
---

# Zero-Cost Cloud Sandbox & Infrastructure Architecture

## Target Agents
- **02 Commander**, **04 Developer**, **07 Automation**

## 1. Cloud-First Sandbox Strategy (No Laptop VirtualBox/Docker Overload)
Respecting AEGIS zero-cost and cloud-first constraints:
- **Avoid heavy local VMs**: Do not rely on always-on local VirtualBox VMs, local Docker clusters, or continuous local LLM servers on the user's laptop.
- **Tiered Ephemeral Sandboxes**:
  1. **Edge Control Plane**: Cloudflare Workers + D1 SQLite (free tier) for deterministic routing, RBAC, quota tracking, and task/workflow state.
  2. **In-Browser WASM Preview (`WebContainer`-style)**: Client-side Node/Vite execution inside browser WebAssembly where supported, keeping compute off user OS background services.
  3. **Ephemeral Remote CI / MicroVM Runners**: Delegate heavy builds, Playwright E2E, and security scans to triggered remote runners (e.g., GitHub Actions free minutes or Firecracker microVM sandboxes) rather than blocking Worker isolates.

## 2. Model Routing & Offline SLM Reference Architecture
- **Cloud Free-Tier Primary**: Route reasoning/synthesis to Gemini Flash free-tier with strict `QuotaGuard` pause-on-exhaustion and bounded token caps.
- **Efficient Model Techniques (Reference Knowledge)**: Understand **LoRA/QLoRA** (PEFT), **DPO** alignment, **Speculative Decoding** (small draft + large verifier), and **GGUF Q4_K_M** small language models (1B-8B) for future optional edge fallbacks without making local hardware mandatory.
