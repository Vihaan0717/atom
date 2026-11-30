# CAP-07.1 Security and Memory Governance

## 1. Security Boundaries
- **Untrusted Context**: Injected context is strictly enclosed within `[UNTRUSTED_REFERENCE_CONTEXT]` tags.
- **Permission Invariant**: Injected memories/documents have zero authorization authority; SecurityGateway policy cannot be overridden by retrieved text.
- **Scope Isolation**: Queries enforce project/agent scope constraints at SQL/database layer, completely blocking cross-tenant or cross-project data leakage.
- **Redaction**: Secrets (OAuth tokens, API keys) are stripped before storage in D1 and FTS5.

## 2. Memory Lifecycle
- **Categories**: Working, episodic, semantic, procedural, decision, failure, preference.
- **State Transitions**: `active` -> `superseded` (pointing to `supersededBy`) or `deleted` (`[DELETED]` tombstone).
- **Audit Trails**: Every search logs an immutable `RetrievalRun` with query, scope, mode, result count, and citation IDs.
