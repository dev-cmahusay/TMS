# 04 — Data and Security

Migrations live in `supabase/migrations/` (`0001` through `0009_general_multi_department_redesign.sql`). Generated TypeScript types live in `src/lib/database.types.ts`. All timestamps are `timestamptz` (UTC in storage, displayed in `Asia/Manila`).

## Tables

### `departments`

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | uuid | PK DEFAULT `gen_random_uuid()` |
| `name` | text | NOT NULL, CHECK length 2–80, case-insensitive unique index |
| `code` | text | NULL, CHECK 2–16 chars `^[A-Za-z0-9_-]+$`, partial unique index |
| `description` | text | NULL, CHECK length ≤ 300 |
| `is_active` | boolean | NOT NULL DEFAULT `true` |
| `sort_order` | integer | NOT NULL DEFAULT `0` |
| `created_at` / `updated_at` | timestamptz | NOT NULL DEFAULT `now()` |

### `roles` & `role_permissions`

- `roles`: `id` (uuid PK), `name` (2–60 chars, case-insensitive unique), `description` (≤ 300), `is_default` (boolean, partial unique index enforcing at most one default role), `is_active`, `sort_order`, `created_at`, `updated_at`.
- `role_permissions`: PK `(role_id, permission)`, `role_id` FK → `roles(id)` ON DELETE CASCADE, `permission` CHECK IN the 12 atomic capabilities (`tickets.create`, `tickets.view_department`, `tickets.view_all`, `tickets.handle`, `tickets.assign`, `tickets.transfer`, `dashboard.view`, `admin.departments`, `admin.categories`, `admin.roles`, `admin.users`, `admin.audit`).
- Trigger `role_permissions_before_delete_trg`: prevents removing `admin.roles` or `admin.users` if it would leave zero active users with that capability.

### `profiles` & `user_departments`

- `profiles`: `id` (PK, FK → `auth.users(id)` ON DELETE CASCADE), `full_name` (2–100 chars), `external_id` (nullable, 2–64 chars, case-insensitive unique when set), `contact_number` (nullable phone regex), `role_id` (NOT NULL, FK → `roles(id)` ON DELETE RESTRICT), `status` (`pending` | `active` | `disabled`), `must_change_password` (boolean), `created_at`, `updated_at`.
- Trigger `on_auth_user_created`: inserts profile with the configured default role (`roles.is_default = true`).
- Trigger `profiles_before_update_trg`: blocks self-role/self-status changes and blocks removing `admin.roles` / `admin.users` from the last active administrator.
- `user_departments`: PK `(user_id, department_id)`, `user_id` FK → `profiles(id)` ON DELETE CASCADE, `department_id` FK → `departments(id)` ON DELETE RESTRICT. Index on `(department_id, user_id)`.

### `account_directory`

- Pre-approved roster for `/activate`: `id` (uuid PK), `external_id` (case-insensitive unique), `full_name`, `claim_code_hash` (64-char SHA-256 hex of `claim:<CODE>`), `default_role_id`, `default_department_id`, `claimed_by` (unique FK → `profiles(id)`), `claimed_at`, `created_at`.
- Plaintext activation codes are never stored; only displayed once on creation/import (with CSV download).

### `categories`

- `id` (smallint PK identity), `department_id` (uuid NOT NULL FK → `departments(id)` ON DELETE RESTRICT), `name` (2–50 chars), `is_active`, `sort_order`, `created_at`, `updated_at`.
- Unique index `categories_dept_name_lower_uq` on `(department_id, lower(trim(name)))`.
- Unique constraint `categories_dept_id_uq` on `(department_id, id)` for composite FK enforcement from `tickets`.

### `tickets`

- `id` (uuid PK), `ref` (`TK-000001` sequence), `requester_id` (uuid FK → `profiles(id)` ON DELETE RESTRICT, `CHECK (requester_id IS NOT NULL) NOT VALID`), `department_id` (uuid NOT NULL FK → `departments(id)` ON DELETE RESTRICT), `category_id` (smallint NOT NULL FK → `categories(id)`), `subject` (3–150 chars), `description` (10–5,000 chars), `status` (`new` | `assigned` | `in_progress` | `waiting_on_requester` | `resolved`), `priority` (`low` | `normal` | `high` | `urgent`), `assignee_id` (uuid NULL FK → `profiles(id)`), `created_at`, `updated_at`, `resolved_at`.
- Composite FK `tickets_dept_category_fkey`: `(department_id, category_id) REFERENCES categories(department_id, id)` — guarantees a ticket's category always belongs to its department.
- CHECKs: `(status = 'new') = (assignee_id IS NULL)` and `(status = 'resolved') = (resolved_at IS NOT NULL)`.
- Indexes: `(department_id, status, created_at DESC)`, `(requester_id, created_at DESC)`, `(assignee_id, status)`, `(resolved_at) WHERE resolved_at IS NOT NULL`.
- Note for PostgREST queries: because `tickets` has both `tickets_category_id_fkey` and `tickets_dept_category_fkey`, always embed categories with explicit hint `categories!tickets_category_id_fkey(...)` and departments with `departments!tickets_department_id_fkey(...)`.

### `ticket_messages`, `ticket_attachments`, `notifications`, `audit_logs`, `rate_limits`

- `ticket_messages`: `id`, `ticket_id`, `author_id` (`NULL` = system event), `body` (1–5,000 chars), `is_internal` (bool), `created_at`. No `email_status` column.
- `ticket_attachments`: `id`, `ticket_id`, `storage_path`, `mime_type` (`image/jpeg|png|webp`), `size_bytes` (≤ 5 MB), `uploaded_by`, `created_at`. Trigger enforces max 3 per ticket.
- `notifications`: `id`, `user_id` (FK → `profiles`), `ticket_id` (FK → `tickets`), `type`, `title`, `body`, `is_read`, `created_at`. Index `(user_id, is_read, created_at DESC)`. Trigger allows authenticated users to update only `is_read`.
- `audit_logs`: immutable append-only log covering `entity_type IN ('ticket', 'profile', 'department', 'category', 'role', 'directory')`.
- `rate_limits`: server-only hourly counters (`check_rate_limit` RPC, `service_role` only), used to protect `/activate`.

## Status Transitions & Guards

Shared source of truth: `src/lib/tickets/transitions.ts`, mirrored in `public.tickets_before_update()`.

| From \ To | new | assigned | in_progress | waiting_on_requester | resolved |
| --- | --- | --- | --- | --- | --- |
| **new** | — | yes | yes¹ | yes¹ ² | yes¹ |
| **assigned** | yes³ | — | yes | yes² | yes |
| **in_progress** | yes³ | yes | — | yes² | yes |
| **waiting_on_requester** | yes³ | no | yes⁴ | — | yes |
| **resolved** | no | no | yes⁵ (reopen) | no | — |

¹ Auto-assigns current handler if unassigned.
² Requires a public message to the requester in the same submission.
³ Moving to `new` clears `assignee_id` and requires `tickets.assign` (or happens automatically on `tickets.transfer`).
⁴ Also triggered automatically when the requester posts a reply in-app.
⁵ Allowed for both department handlers and the ticket's requester.

## Row-Level Security (RLS ON for every table, default deny)

- **`anon`:** Zero table access. Can execute only `public.health_check()`.
- **Helper functions** (`SECURITY DEFINER`, `STABLE`, `SET search_path = public`, called via `(select ...)` for initPlan caching): `is_active_user()`, `has_permission(p_perm)`, `my_department_ids()`, `is_ticket_staff(p_ticket_id)`, `can_view_ticket(p_ticket_id)`, `can_handle_ticket(p_ticket_id)`, `user_has_permission(p_user_id, p_perm)`.
- **Key isolation rules:**
  - `tickets`: visible to `requester_id = auth.uid()`, `tickets.view_all`, or `tickets.view_department` in `my_department_ids()`.
  - `ticket_messages`: requesters can SELECT and INSERT **only** `is_internal = false` on their own tickets; internal notes are unreadable by requesters at the DB layer.
  - Cross-department staff privacy: a handler in Dept A who submits a ticket to Dept B is treated strictly as a requester on that Dept B ticket.
  - `storage.objects` (`ticket-attachments` private bucket): SELECT requires `can_view_ticket(ticket_id)` extracted from `tickets/{ticket_id}/...` so requesters and authorized department staff can both view signed URLs (600 s TTL).
  - `account_directory`: accessible only to `admin.users` (and `service_role` during `/activate`).

## Secrets & Environment Variables

| Name | Where | Public? |
| --- | --- | --- |
| `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY` | env / `wrangler.toml` | Yes |
| `PUBLIC_TURNSTILE_SITE_KEY` | env / `wrangler.toml` (optional) | Yes |
| `SUPABASE_SERVICE_ROLE_KEY` | Cloudflare secret | **No** — `src/lib/server/supabase-admin.ts` only |
| `TURNSTILE_SECRET_KEY` | Cloudflare secret (optional) | No |
| `RATE_LIMIT_IP_PER_HOUR` (20), `RATE_LIMIT_ID_PER_HOUR` (5) | env / `wrangler.toml` | No |
| `SENTRY_DSN` | env (optional) | Yes |
