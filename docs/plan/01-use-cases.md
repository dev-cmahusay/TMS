# 01 — Use Cases (General Multi-Department TMS)

Binding source: [AGENTS.md](../../AGENTS.md). If this file conflicts with it, AGENTS.md wins.

## Core Design Decisions

| # | Topic | Decision |
| --- | --- | --- |
| D1 | Communication | 100% in-system. No outbound email or Resend integration. Two-way ticket threads at `/app/tickets/[ref]` + in-app notifications at `/app/notifications`. |
| D2 | Account onboarding | Hybrid model: (1) **Roster Activation** (`/activate`) using Unique ID + one-time hashed Activation Code where users set their own password (never using ID as a password); (2) **Admin Account Management** (`/app/admin/users`) for direct creation with `must_change_password` flag. |
| D3 | Sign-in identifier | Single field accepting **Email OR Unique ID** (e.g., School/Employee ID) + password at `/login`, so users without email addresses can still have accounts. |
| D4 | Configurable RBAC | Zero hardcoded role names in app logic. Roles live in `roles` with atomic capability grants in `role_permissions`, paired with multi-department membership in `user_departments`. |
| D5 | Configurable structure | Departments (`departments`), department-scoped categories (`categories`), and roles (`roles`) are all admin-editable, reorderable, archivable, and safely removable (hard-deleted when unused, archived when referenced by history). Priorities (`low`/`normal`/`high`/`urgent`) and workflow statuses remain standardized. |
| D6 | Abuse protection | Postgres `rate_limits` RPC (+ optional Cloudflare Turnstile) on public `/activate`; authenticated ticket creation protected by session + RLS. |
| D7 | Free-tier hosting | Cloudflare Workers Free, Supabase Free (Singapore), optional Turnstile, Sentry Developer, UptimeRobot Free. Zero paid domain or email provider required. |

## Actors (Permission-Driven, Configurable Roles)

| Actor Pattern | Typical Permissions | Notes |
| --- | --- | --- |
| **Requester** (default role) | `tickets.create` | Submits tickets to any active department, views/replies to own tickets, reopens resolved own tickets, receives in-app notifications. Never sees internal notes. |
| **Department Staff** | `tickets.create`, `tickets.view_department`, `tickets.handle`, `dashboard.view` | Sees and works tickets routed to their assigned department(s); self-claims unassigned tickets; posts public replies and internal notes. When submitting a ticket to *another* department, acts strictly as a Requester on that ticket. |
| **Department Head** | Department Staff + `tickets.assign`, `tickets.transfer` | Manages department workload (`/app/workload`), assigns/reassigns/unassigns within their department, and transfers misrouted tickets to other departments. |
| **System Admin** | All permissions (`admin.*`, `tickets.view_all`, etc.) | Configures departments, categories, roles, users/directory, and views organization-wide dashboard and audit logs. |

---

## UC-01 Activate Account via Roster ID + Activation Code

- **Actor:** New user (pre-loaded in `account_directory`)
- **Trigger:** Opens `/activate`.
- **Main flow:**
  1. User enters their Unique ID (`external_id`), one-time 8-character Activation Code, optional email, new password (8+ chars), confirmation, and privacy consent.
  2. Server action checks optional Turnstile and rate limits (`20/IP/h`, `5/ID/h`), validates via `activateAccountSchema`, hashes the code with SHA-256, and verifies an unclaimed match in `account_directory`.
  3. Server creates the Supabase Auth user (using the provided email or synthesized internal `id.<slug>@users.tms.local`), creates/updates `profiles` with the directory's default role (or system default role), adds optional default department membership, marks the directory entry claimed, logs `user.activated`, and signs the user in.
- **Failure flows:** Invalid ID/code or already claimed returns a generic error (no ID enumeration). Rate limit returns HTTP 429.

## UC-02 Sign In, Sign Out & Forced Password Change

- **Actor:** Any user with an active account
- **Trigger:** Opens `/login` or any `/app/*` URL while signed out (redirects to `/login?next=<path>`).
- **Main flow:**
  1. User enters Email or Unique ID + Password.
  2. Server resolves Unique ID to the underlying Auth email via `resolveAuthEmailForIdentifier`, signs in via Supabase Auth, and loads the active profile, role permissions, and department memberships.
  3. If `must_change_password = true`, redirects to `/app/account?force_password=1` until the user sets a new personal password.
  4. Otherwise redirects to safe `next` or `/app` (pure requesters without `dashboard.view` redirect from `/app` to `/app/my-tickets`).
- **Failure flows:** Wrong credentials → generic error. Disabled/pending account → session ended, error shown.

## UC-03 Submit a Multi-Department Ticket (with up to 3 images)

- **Actor:** Any active user with `tickets.create`
- **Trigger:** Opens `/app/tickets/new`.
- **Main flow:**
  1. User picks an active **Department**; the **Category** dropdown dynamically filters to active categories belonging to that department.
  2. User enters **Subject** (3–150 chars), **Description** (10–5,000 chars), and optionally attaches up to 3 images (browser-resized to 1600 px longest side, JPEG/PNG/WebP ≤ 5 MB).
  3. Server action `?/create` validates with `createTicketSchema`, verifies department and category belong together and are active, inserts the ticket (`requester_id = current user`, `status = 'new'`, `priority = 'normal'`), inserts a system thread message, records `ticket.created` in `audit_logs`, notifies active members of the target department in-app, and issues signed upload URLs.
  4. Browser uploads images directly to Supabase Storage and calls `?/finalize` (magic-byte verified), then redirects to `/app/tickets/[ref]`.

## UC-04 Track Own Requests & Communicate In-App

- **Actor:** Requester (including staff who submitted a ticket to another department)
- **Trigger:** Opens `/app/my-tickets`, `/app/notifications`, or `/app/tickets/[ref]`.
- **Main flow:**
  1. `/app/my-tickets` lists tickets created by the current user with status tabs and department filters.
  2. Opening `/app/tickets/[ref]` auto-marks unread notifications for that ticket as read and shows ticket details, signed image attachments, and all non-internal messages (internal notes are excluded at the RLS level).
  3. Posting a reply appends an `is_internal = false` message and notifies the assignee (or department members if unassigned). If the ticket status was `waiting_on_requester`, it automatically transitions back to `in_progress`.
  4. On a `resolved` ticket, the requester can click **Reopen ticket** (`resolved → in_progress`), notifying the department.

## UC-05 Department Queue, Triage & Workload Management

- **Actor:** Department Staff / Department Head / System Admin
- **Trigger:** Opens `/app/tickets` or `/app/workload`.
- **Main flow:**
  1. `/app/tickets` shows tickets routed to the user's assigned department(s) (or all departments if `tickets.view_all`), filterable by department, status, `Assigned to me`, and assignee.
  2. `/app/workload` (requires `tickets.assign`) displays unassigned tickets and per-handler workload in the user's visible department(s), allowing assignment only to active handlers belonging to each ticket's department.

## UC-06 Handle Ticket, Internal Notes, Replies & Department Transfer

- **Actor:** Department handler (`tickets.handle` for the ticket's department or `tickets.view_all`)
- **Trigger:** Opens `/app/tickets/[ref]`.
- **Main flow:**
  1. Update **Status**, **Priority**, and **Assignee** with optimistic concurrency (`expected_updated_at`).
     - Handlers without `tickets.assign` can self-claim unassigned tickets; reassigning or unassigning requires `tickets.assign`.
     - Entering `waiting_on_requester` requires a public message to the requester and notifies them in-app.
     - Entering `resolved` sets `resolved_at`, posts the resolution note (or default text), and notifies the requester.
  2. Composer defaults to **Internal note** (`is_internal = true`, visible only to department staff) and switches explicitly to **Reply to requester** (`is_internal = false`, notifies requester in-app).
  3. **Transfer Department** (requires `tickets.transfer`, non-resolved tickets): choose target active department + target category + optional reason → resets `assignee_id = null` and `status = 'new'`, posts a system event, logs `ticket.transferred`, and notifies the receiving department and requester.

## UC-07 Department-Scoped Dashboard

- **Actor:** Any user with `dashboard.view`
- **Trigger:** Opens `/app`.
- **Main flow:** Calls `dashboard_stats(p_department_id)` (`SECURITY INVOKER`, RLS-scoped) to display open totals + status breakdown, 30-day average resolution time, per-department breakdown (when multiple departments are visible), and per-handler counts. Users without `dashboard.view` redirect automatically to `/app/my-tickets`.

## UC-08 Configurable Administration

Each admin route is guarded by its specific `admin.*` permission (never a hardcoded role name):
- **Departments (`/app/admin/departments`, `admin.departments`):** Add, edit, reorder, archive/activate, or permanently remove unused departments.
- **Categories (`/app/admin/categories`, `admin.categories`):** Filter by department; add, rename, reorder, archive/activate, or permanently remove unused categories.
- **Roles (`/app/admin/roles`, `admin.roles`):** Create/edit custom roles by toggling atomic permissions, set the default role for new accounts, archive/activate, or remove unused roles (protected by last-admin DB guards).
- **Users & Activation Directory (`/app/admin/users`, `admin.users`):** Create accounts directly (with `must_change_password`), edit user roles/status/department memberships, reset passwords, and manage the Activation Directory (single entry or bulk CSV import up to 200 rows with one-time downloadable CSV activation codes).
- **Audit Log (`/app/admin/audit`, `admin.audit`):** Search and filter immutable audit records across tickets, assignments, departments, categories, roles, and users/directory.
