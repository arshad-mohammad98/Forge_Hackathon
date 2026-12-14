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

- **Light Theme Only:** Always keep `color-scheme: light` (`#F7F6F3` warm off-white background, `#FFFFFF` card/panel surfaces, `#E4E2DC` borders). Never add dark themes, dark gradients, neon, glow, glassmorphism, or emoji.
- **Design Tokens Only:** Define all palette, shadow, and wash tokens once in `frontend/src/app/globals.css`. Palette: primary blue `#2457C5` (`--primary-dark` `#1B449C`, `--primary-tint` `#E8EFFC`), teal `#0E8F83` (`--teal-dark`, `--teal-tint` `#E2F4F1`), amber `#D98A0B` (`--amber-dark`, `--amber-tint` `#FDF1DC`), coral `#E0573F` (`--coral-dark`, `--coral-tint` `#FCE9E4`), violet `#6B4FD8` (`--violet-dark`, `--violet-tint` `#EEEAFB`), plus semantic `danger`, `warning`, `success`, and `neutral` pairs. Never hardcode hex, RGB, or Tailwind slate/cyan colors outside `globals.css`. Always pair text on tint backgrounds with the `dark` variant (or solid where WCAG AA `>= 4.5:1` holds).
- **Supporting Color Organization & Soft Effects:** Supporting colors organize data systematically (e.g., incident types: `phishing` = coral, `suspicious_login` = amber, `malware` = violet, `data_exposure` = teal, `other` = neutral; 3px colored top borders on feature/stat cards; chart series in palette order `#2457C5`, `#0E8F83`, `#D98A0B`, `#E0573F`, `#6B4FD8`). Soft pastel light washes (`40–60%` tint opacity) are allowed behind hero, CTA, and auth backgrounds, and subtle vertical `primary -> primary-dark` gradients on primary buttons (never gradient text). Neutral-blue tinted shadows (`--shadow-sm` at rest, `--shadow-md` on hover, `--shadow-lg` on dropdowns, dialogs, and hero previews) and meaningful `36px` tinted icon containers (`lucide-react`) are encouraged.
- **Typography & Copy:** Use `Inter` for UI (`14px` in the app portal, `16px` on public pages) and reserve `Source Serif 4` for `h1` page titles, landing headlines, and the plain-text brand wordmark (`CampusGuard` from `src/lib/brand.ts`). Write plain, calm sentence-case copy without hype or exclamation marks.
- **Purposeful Motion & Reduced Motion:** Use shared durations (`150ms` fast, `250ms` base, `500ms` slow) and easing `cubic-bezier(0.22, 1, 0.36, 1)` from `src/lib/motion.ts` (`motion/react` + `<MotionConfig reducedMotion="user">`). Animate `transform` and `opacity` wherever possible, play scroll/chart/stepper/count-up entrances once only (no pulsing live dots or infinite loops except the 6s subtle hero card float), and ensure all CSS and Motion animations disable cleanly under `prefers-reduced-motion` with content immediately visible.
