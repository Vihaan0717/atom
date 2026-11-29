# AEGIS 3.0 — Cost & Quota Policy (₹0 Target)

## Mandatory Budget Constraint
- **Initial Infrastructure & Operating Budget**: ₹0.
- **No Paid APIs**: No mandatory paid subscriptions, paid LLM tiers, or paid cloud services.

## Quota Protection Rules
1. **Explicit Budgets**: Every task and daily provider window has configurable token and request limits.
2. **Graceful Pause**: When a free-tier quota is exhausted, AEGIS must pause execution, persist pending tasks in D1, and notify the user. Never auto-upgrade to a paid tier.
3. **Concurrency Caps**: Maximum 2 concurrent AI workers and maximum 10–15 task iterations initially.
4. **Local Laptop Protection**: No local LLMs, Ollama, Docker, Kubernetes, or heavy media rendering on the user's machine.
