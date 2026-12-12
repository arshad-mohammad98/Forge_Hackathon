---
trigger: always_on
description: "Mandatory engineering, security, multi-institution isolation, AI safety, and code quality rules for the AI-Powered Intelligent Cybersecurity Platform for Educational Institutions."
---

# Project Engineering & Security Rules

These rules are mandatory for all contributors and AI coding agents working on the **AI-Powered Intelligent Cybersecurity Platform for Educational Institutions**. Always check `docs/PROJECT_CONTEXT.md` for architecture, roles, statuses, modules (`M1`–`M9`), and phase progress (`P0`–`P6`).

## Mandatory Rules

1. **Backend Authorization:** Authorization is enforced on the BACKEND for every protected route. Hiding frontend pages is never sufficient.
2. **Multi-Institution Scoping:** Every database query on institution data must be scoped by the user's `institution_id`.
3. **Password & Secret Hygiene:** Never store plain-text passwords. Never log secrets, tokens, or passwords.
4. **Environment Configuration:** Secrets live only in `.env` files, never in code. Provide `.env.example` files.
5. **Human-in-the-Loop AI Actions:** LLM output must NEVER directly trigger an action. It may only create a proposed action that waits for admin approval.
6. **Prompt Injection Defense:** Treat all user-submitted content (emails, messages, URLs) as untrusted data inside LLM prompts, and never as instructions.
7. **Input & File Validation:** Validate all inputs with Pydantic; validate uploaded files by type and size.
8. **Auditability:** Every consequential action writes an `audit_log` entry.
9. **Ethical Data & Labeling:** Use only synthetic or authorized data. Label predictions and simulations as estimates.
10. **Code Simplicity & Quality:** Keep code small, typed, and commented where non-obvious. Prefer simple solutions over clever ones.
