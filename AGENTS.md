# AGENTS.md — General Multi-Department Ticket Management System (TMS)

Instructions for AI coding agents working in this repository. Read fully before making changes.

## Project

A general-purpose, multi-department Ticket Management System (TMS) usable by any organization (schools, SMEs, offices). Every user has an account, creates tickets routed to a chosen department, and communicates entirely inside the system. Departments, categories, and roles/permissions are all admin-configurable from within the UI without code changes.

## Stack (do not substitute without asking)

- Language: TypeScript (strict mode)
- App: SvelteKit (server-side form actions, no separate API layer)
- Hosting: Cloudflare Workers/Pages via `@sveltejs/adapter-cloudflare`
- Database, auth, files: Supabase (Postgres, Auth, Storage), Singapore region
- Validation: Zod — shared by client and server
- Styling: Tailwind CSS v4 with design tokens (see "Styling"), no component library
- Spam/abuse protection: Postgres `rate_limits` (+ optional Cloudflare Turnstile on public `/activate`)
- Monitoring: Sentry, UptimeRobot

Runtime constraints (Cloudflare free plan): 10 ms CPU per request, no local disk, no Node-only APIs. Do not add heavy server-side processing (image resizing, PDF generation) — do it in the browser or defer it.

## Scope

In scope:
1. Authenticated accounts for all users (no anonymous ticketing, no email notifications).
2. Hybrid account onboarding:
   - **Roster Activation (`/activate`)**: Admin imports/adds IDs to `account_directory` → one-time Activation Code generated (stored hashed) → user verifies ID + Activation Code and sets their own password.
   - **Admin Account Management (`/app/admin/users`)**: Admin creates users directly (with `must_change_password` flag), manages roles, department memberships, and account status (`active` / `disabled` / `pending`).
   - Sign in via **Email or Unique ID + Password** at `/login`.
3. Department routing:
   - Authenticated users submit tickets at `/app/tickets/new`, choosing an active **Department**, a department-scoped **Category**, subject, description, and up to 3 images.
   - Each department receives and manages tickets routed to it; authorized users can transfer misrouted tickets to another department.
4. Ticket statuses: `new`, `assigned`, `in_progress`, `waiting_on_requester`, `resolved`. Priorities: `low`, `normal`, `high`, `urgent`.
5. Two-way in-system communication:
   - Unified ticket thread at `/app/tickets/[ref]` with strict visibility separation (`is_internal = false` visible to requester + department handlers; `is_internal = true` hidden from requesters at the RLS level).
   - Requester replies on `waiting_on_requester` tickets automatically transition back to `in_progress`. Requesters can reopen `resolved` tickets.
   - In-app notifications (`/app/notifications` + unread badge in `AppShell`).
6. Configurable administration (zero hardcoded departments, categories, or roles):
   - `/app/admin/departments` — add, edit, reorder, archive/delete departments
   - `/app/admin/categories` — add, rename, reorder, archive/delete categories per department
   - `/app/admin/roles` — add, edit, archive/delete custom roles by toggling atomic permission capabilities
   - `/app/admin/users` — manage users, department memberships, and activation directory (including CSV import)
   - `/app/admin/audit` — immutable audit log across tickets, departments, categories, roles, users, and directory
7. Department-scoped dashboard (`/app`) & workload management (`/app/workload`).

Out of scope until asked: multi-tenant SaaS portals, SLA timers, job-order PDFs, billable time/parts, email/SMS/Viber notifications, realtime websockets.

## Data model (outline)

- `departments` (id, name, code, description, is_active, sort_order, created_at, updated_at)
- `roles` (id, name, description, is_default, is_active, sort_order, created_at, updated_at)
- `role_permissions` (role_id → roles, permission)
- `profiles` (id → auth.users, full_name, external_id, contact_number, role_id → roles, status, must_change_password, created_at, updated_at)
- `user_departments` (user_id → profiles, department_id → departments)
- `account_directory` (id, external_id, full_name, claim_code_hash, default_role_id, default_department_id, claimed_by, claimed_at, created_at)
- `categories` (id, department_id → departments, name, is_active, sort_order, created_at, updated_at)
- `tickets` (id, ref, requester_id → profiles, department_id → departments, category_id → categories, subject, description, status, priority, assignee_id → profiles, created_at, updated_at, resolved_at)
- `ticket_messages` (id, ticket_id, author_id nullable, body, is_internal bool, created_at)
- `ticket_attachments` (id, ticket_id, storage_path, mime_type, size_bytes, uploaded_by, created_at)
- `notifications` (id, user_id, ticket_id, type, title, body, is_read, created_at)
- `audit_logs` (id, actor_id, actor_name, action, entity_type, entity_id, entity_label, summary, metadata, created_at)
- `rate_limits` (key, window_start, count)

Migrations live in `supabase/migrations/` and are committed. Keep `src/lib/database.types.ts` in sync with migrations. Never edit the production schema by hand.

## Security rules (non-negotiable)

- Row-level security ON for every table, default deny. Write explicit permission-based policies; `anon` has no table access.
- Internal notes (`ticket_messages.is_internal = true`) must NEVER be readable by ticket requesters (enforced in RLS).
- The Supabase `service_role` key is server-only. Never import it in client code or expose it via `PUBLIC_` env vars.
- Account activation (`/activate`) happens ONLY through the SvelteKit server action after rate limiting and hashed activation code verification. Never use School/Employee ID as an initial password.
- Validate every input on the server with the shared Zod schema, even if the client validated it.
- Never render user-provided content as raw HTML (`{@html}` forbidden).
- Secrets live in environment variables / Cloudflare secrets. Never commit `.env`.

## Image uploads

- Private storage bucket only (`ticket-attachments`). Serve via short-lived signed URLs (600 s).
- Path format: `tickets/{ticket_id}/{uuid}.{ext}`. Never use the original filename.
- Allow JPEG, PNG, WebP only; max 5 MB each, max 3 per ticket. Verify magic bytes on the server, not just by extension.
- Resize in the browser before upload (longest side ~1600 px).
- Uploads use a single-file signed upload URL issued by the authenticated server action.

## Styling (reusable and uniform)

Visual theme: **Swiss Ops** — 2 colors (Slate Navy `#0F172A` + Cool Paper `#F8FAFC`) + 1 accent (Cerulean `#0369A1` light / `#38BDF8` dark), Light + Dark mode from day one, `Inter` + `JetBrains Mono` (for ticket refs/metrics). Full spec and WCAG 2.2 AA tokens live in `design-system/tms/MASTER.md` and `design-system/tms/tokens.css`. Keep the theme swappable by editing tokens in one place.

- Define all design tokens as CSS variables in `src/app.css` and map them in the Tailwind `@theme inline` block.
- Support Light + Dark mode via `prefers-color-scheme: dark` with optional `data-theme="light" | "dark"` override on `<html>`.
- Never hard-code colors, font sizes or pixel spacing in components. Use token-based Tailwind classes only, no arbitrary values like `bg-[#123456]`.
- Reuse UI primitives in `src/lib/components/ui/`: `Button`, `Input`, `Textarea`, `Select`, `Field`, `Card`, `Badge`, `Table`, `Modal`, `Alert`, `PageHeader`.
- Page layouts live in `src/lib/components/layout/` (`AppShell`, `PublicShell`).
- Ticket status and priority colors come from one mapping in `src/lib/ui/status.ts`, used by `Badge` only.
- Mobile-first, accessible focus states, labels on all inputs, sufficient contrast, no information conveyed by color alone.

## Conventions

- Prefer small, readable files; no premature abstractions.
- Use SvelteKit form actions and `+page.server.ts` loaders; avoid client-side fetching where a loader works.
- Keep dependencies minimal. Ask before adding any new package.
- Errors: return user-friendly messages; log details to Sentry/server logs, never stack traces to users.
- Copy and UI text in English; currency in PHP (₱); dates in Asia/Manila timezone for display, UTC in storage.

## Commands

```bash
npm install            # install dependencies
npm run dev            # local dev server
npm run check          # type-check (svelte-check)
npm run test           # unit tests (Vitest)
npm run build          # production build
npx wrangler deploy    # deploy to Cloudflare (or via Git integration)
supabase start         # local Supabase
supabase db reset      # apply migrations locally
supabase gen types typescript --local > src/lib/database.types.ts
```

## Definition of done

- Type-check (`npm run check`), unit tests (`npm run test`), and production build (`npm run build`) pass.
- New tables have RLS policies and are covered by a migration.
- No secrets or `service_role` usage in client code.
- No hardcoded departments, categories, or role names in application authorization logic.
- Playwright smoke test covers end-to-end multi-department flow.

## Change workflow (every task)

1. Read the relevant code and `docs/` first. State assumptions.
2. Make the smallest change that meets the task; reuse existing code and primitives; add no new dependency without asking.
3. Add or update a test for the change.
4. Run type-check and tests (and the Playwright E2E test for user-facing changes). Report results honestly, including failures.
