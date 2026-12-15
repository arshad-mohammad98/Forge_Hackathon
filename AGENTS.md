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

- **Light Theme Only (Blue Identity):** Always keep `color-scheme: light` centered on pale sky blues, clear mid-blue, and deeper blue ink. Never add dark navy or near-black sections, neon, glow, glassmorphism, blurred blobs, dot or grid backgrounds, gradient text, stock photos, or emoji.
- **Design Tokens Only:** Define all palette, shadow, and wash tokens once in `frontend/src/app/globals.css`. Palette: `--background` `#F3F8FE`, `--surface` `#FFFFFF`, `--sky-100` `#E6F0FC`, `--sky-200` `#CFE2F8`, `--sky-300` `#A9CBF2`, `--primary` `#2B6CD4`, `--primary-hover` `#2259B0`, `--primary-tint` `#E6F0FC`, `--ink` (`--foreground`) `#14233B`, `--muted-foreground` `#52627A`, `--border` `#D9E4F2`, secondary `--teal` `#1A9E9E` (`--teal-tint` `#DFF3F3`, `--teal-dark` `#0F6E6E`), rare `--amber` `#F2A93B` (`--amber-tint` `#FDF1DC`, `--amber-dark` `#8A5300`), plus existing semantic `danger`, `warning`, `success`, and `neutral` pairs. Never hardcode hex, RGB, or Tailwind slate/cyan colors outside `globals.css`. Maintain WCAG AA (`>= 4.5:1`) text contrast everywhere.
- **Color Blocks, Hierarchy & Restrained Effects:** Alternate clean sections (`background`, `white`, `sky-100`, `sky-200`, and solid `primary` mid-blue bands with white text) using curved SVG section transitions, soft blue-tinted shadows (`--shadow-sm` at rest, `--shadow-md` on hover, `--shadow-lg` on hero previews/dropdowns/dialogs), `3px` colored top borders where helpful, subtle `primary -> primary-hover` gradients on primary buttons, and plain primary `lucide-react` icons (`20px`) without repeating identical colored icon-card rows or hype patterns. Reserve amber as a rare highlight (at most one per section).
- **Typography & Copy:** Use `Inter` for UI (`14px` in the app portal, `16px` on public pages) and `Source Serif 4` for `h1`/`h2`/`h3` headlines, large display numerals, and the plain-text brand wordmark (`BRAND_NAME` from `src/lib/brand.ts`). Write calm sentence-case copy without all-caps tracked labels, exclamation marks, or hype words.
- **Purposeful Motion & Reduced Motion:** Use shared durations (`150ms` fast, `250ms` base, `500ms` slow) and easing `cubic-bezier(0.22, 1, 0.36, 1)` from `src/lib/motion.ts` (`motion/react` + `<MotionConfig reducedMotion="user">`). Animate `transform` and `opacity` wherever possible (fade-ups once on view with `60ms` stagger, hand-drawn hero SVG underline, single `6s` hero drift, count-ups, line/bar draws, card lift `2px`, `0.98` button press, link underlines, FAQ height + chevron), and disable all animations cleanly under `prefers-reduced-motion` with content immediately visible.
