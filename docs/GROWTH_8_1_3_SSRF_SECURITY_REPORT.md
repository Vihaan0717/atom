# AEGIS 3.0 — Growth Track 8.1.3 SSRF Security Report

- **URL Validator**: `validateSafePublicUrl()` in `src/core/growthResearchService.ts` blocks `localhost`, `127.*`, `10.*`, `192.168.*`, `172.16-31.*`, `169.254.*`, `::1`, `::ffff:`, `fc/fd/fe80`, numeric/hex IPs, and embedded credentials (`user:pass@`).
