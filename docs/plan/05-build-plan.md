# 05 — Build & Delivery Status

The General Multi-Department TMS redesign has been implemented across all phases on top of the original SvelteKit + Cloudflare Workers + Supabase foundation.

## Dependencies

| Package | Purpose |
| --- | --- |
| `@sveltejs/kit`, `svelte`, `vite`, `typescript`, `svelte-check` | Core full-stack app & type checking |
| `@sveltejs/adapter-cloudflare`, `wrangler` | Cloudflare Workers hosting & deployment |
| `tailwindcss`, `@tailwindcss/vite` | CSS-first Swiss Ops design tokens (Tailwind v4) |
| `@supabase/supabase-js`, `@supabase/ssr` | Postgres, Auth, Storage, cookie SSR sessions |
| `zod` | Shared client + server validation schemas |
| `vitest`, `@playwright/test` | Unit tests and E2E smoke tests |

No external email SDK, component library, icon library, date library, or image-processing library is used.

## Implemented Phases

- [x] **Phase 1 — Database & Security Foundation**
  - Forward-compatible migration [0009_general_multi_department_redesign.sql](../../supabase/migrations/0009_general_multi_department_redesign.sql) (`departments`, `roles`, `role_permissions`, `user_departments`, `account_directory`, `notifications`, department-scoped `categories`, `tickets` with composite FK, permission-based RLS, triggers, `dashboard_stats(p_department_id)`, `health_check()`).
  - Comprehensive idempotent demo seed [supabase/seed.sql](../../supabase/seed.sql).
  - Synced [src/lib/database.types.ts](../../src/lib/database.types.ts) and atomic capability catalog [src/lib/permissions.ts](../../src/lib/permissions.ts).
- [x] **Phase 2 — Auth, Accounts & Permission-Driven Shell**
  - Email-or-ID login at `/login`, Roster Activation at `/activate`, account & forced password change at `/app/account`.
  - Dynamic permission-filtered navigation and unread notification badge in `AppShell.svelte` + theme-blended scrollbars.
  - Removed legacy Resend email module (`src/lib/server/email/`) and anonymous public ticket form.
- [x] **Phase 3 — Configurable Administration UI**
  - `/app/admin/departments`, `/app/admin/categories`, `/app/admin/roles`, `/app/admin/users` (including Activation Directory & bulk CSV import with downloadable one-time codes), and `/app/admin/audit`.
- [x] **Phase 4 — Multi-Department Ticket Workflow & In-App Comms**
  - `/app/tickets/new` (cascading Department → Category + signed image uploads), `/app/my-tickets`, `/app/notifications`.
  - `/app/tickets` (department queue with department/status/mine/assignee filters), `/app/tickets/[ref]` (dual requester/handler view, two-way thread, hidden internal notes, department transfer, auto-resume on requester reply, reopen).
  - Department-scoped `/app` dashboard and `/app/workload` assignment board.
- [x] **Phase 5 — Tests & Documentation**
  - Unit tests (`vitest run`: 8 suites, 41 tests covering schemas, permissions, transitions, audit formatting, attachments, filters, status badges, utils).
  - Updated Playwright smoke tests (`tests/e2e/smoke.spec.ts`, `tests/e2e/smoke-flow.spec.ts`).
  - Updated `AGENTS.md`, `README.md`, `docs/runbook.md`, `.env.example`, `wrangler.toml`, and `docs/plan/*`.
