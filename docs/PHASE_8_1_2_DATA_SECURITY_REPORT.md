# AEGIS 3.0 — Phase 8.1.2 Data Security Report

- **SSRF Protection**: `validateSafePublicUrl()` blocks embedded credentials (`user:pass@`), IPv4 private/loopback/metadata ranges, IPv6 loopback/private/IPv4-mapped ranges (`::ffff:`), and numeric/hex IP encodings.
- **Pricing & Outreach**: `pricing_authority = OWNER_ONLY` and `telephony:outbound_pstn` remain immutably denied in `SecurityGateway`.
