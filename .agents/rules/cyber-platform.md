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

## UI Rules

- **Light Theme Only (Blue Identity):** Always keep `color-scheme: light` centered on pale sky blues (`#F3F8FE`, `#E6F0FC`, `#CFE2F8`, `#A9CBF2`), clear mid-blue (`#2B6CD4` / `#2259B0`), and deep blue ink (`#14233B` / muted `#52627A`). Never add dark navy/near-black sections, neon, glow, glassmorphism, blurred blobs, dot/grid backgrounds, gradient text, or emoji.
- **Design Tokens Only:** Define all palette, shadow, and wash tokens once in `frontend/src/app/globals.css` (`--background`, `--surface`, `--sky-100..300`, `--primary`, `--primary-hover`, `--primary-tint`, `--ink`, `--muted-foreground`, `--border`, `--teal`/`--teal-tint`/`--teal-dark`, `--amber`/`--amber-tint`/`--amber-dark`, plus semantic `danger`, `warning`, `success`, and `neutral` pairs). Never hardcode hex, RGB, or Tailwind slate/cyan colors outside `globals.css`. Maintain WCAG AA (`>= 4.5:1`) contrast on all surfaces.
- **Typography, Layout & Copy:** Use `Inter` for UI (`14px` in the app portal, `16px` on public pages) and `Source Serif 4` for headlines, large display numerals, and the plain-text brand wordmark (`BRAND_NAME` from `src/lib/brand.ts`). Use calm sentence-case copy with no all-caps tracked labels, exclamation marks, or hype language. Alternate crisp blue/white/sky bands with curved SVG dividers, soft shadows (`--shadow-sm/md/lg`), and plain primary icons.
- **Motion & Reduced Motion:** Use `src/lib/motion.ts` durations (`150ms` fast, `250ms` base, `500ms` slow) and `cubic-bezier(0.22, 1, 0.36, 1)` with `<MotionConfig reducedMotion="user">`. All CSS and Motion animations disable cleanly under `prefers-reduced-motion` leaving content visible.
