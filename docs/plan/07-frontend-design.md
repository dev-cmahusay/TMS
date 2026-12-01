# 07 — Frontend Design Plan

Binding sources: [AGENTS.md](../../AGENTS.md), [design-system/tms/MASTER.md](../../design-system/tms/MASTER.md), [design-system/tms/tokens.css](../../design-system/tms/tokens.css), [01-use-cases.md](01-use-cases.md), [02-user-flows.md](02-user-flows.md).

---

## 1. System Rules & Layout Strategy

### 1.1 Styling Invariants
- **Theme:** **Swiss Ops** — 2 colors (`#0F172A` Slate Navy + `#F8FAFC` Cool Paper) + 1 accent (`#0369A1` light / `#38BDF8` dark), Light + Dark mode via `prefers-color-scheme` and `data-theme="light" | "dark"` (with matching `color-scheme: light` / `color-scheme: dark`).
- **Token-only classes:** All colors, borders, radii, shadows, and fonts use CSS variables mapped in `src/app.css` `@theme inline`. No arbitrary hex/pixel Tailwind classes.
- **Theme-blended scrollbars:** `.subtle-scroll` in `src/app.css` styles scrollable rails (desktop sidebar and mobile nav strip) with a thin transparent track and subtle `var(--color-border)` thumb on hover/focus.
- **No `{@html}`:** All user-provided strings render via standard Svelte escaping (`whitespace-pre-wrap` for multi-line text).
- **No external UI or icon packages:** Native HTML controls + primitives in `src/lib/components/ui/` and inline SVGs in `Icon.svelte`.

### 1.2 Responsive Strategy
- **Base (`< 1024px`):** Single-column stacked flow, top mobile header + horizontally scrollable single-row nav strip (`.subtle-scroll`), `min-h-11` (`44px`) touch targets, `text-base` inputs to avoid iOS focus zoom.
- **Desktop (`lg:` `>= 1024px`):** Sticky left navigation rail (`w-60`) in `AppShell.svelte`, multi-column grids for dashboard KPIs, ticket detail (`lg:grid-cols-12` 8/4 split), and admin forms.

---

## 2. Page Shells (`src/lib/components/layout/`)

### 2.1 `PublicShell.svelte` (routes: `/login`, `/activate`, `/privacy`)
- Header with **Ticket Management System** title and `ThemeToggle`.
- Centered card container (`max-w-md` when `narrow`, else `max-w-xl`).
- Footer with Privacy Notice link (and optional Sign in link).

### 2.2 `AppShell.svelte` (routes: `/app/**`)
Navigation is **permission-driven** (zero hardcoded role names):
- **Department section** (shown if user has `dashboard.view`, `tickets.view_department`/`tickets.view_all`, or `tickets.assign`):
  - Dashboard (`/app`)
  - Department queue (`/app/tickets`)
  - Workload (`/app/workload`)
- **My Requests section** (shown to all active users):
  - New ticket (`/app/tickets/new`, if `tickets.create`)
  - My tickets (`/app/my-tickets`)
  - Notifications (`/app/notifications`, with live unread count pill)
- **Administration section** (each link shown only if user holds its `admin.*` permission):
  - Departments (`/app/admin/departments`)
  - Categories (`/app/admin/categories`)
  - Roles (`/app/admin/roles`)
  - Users & Directory (`/app/admin/users`)
  - Audit log (`/app/admin/audit`)
- **Footer:** Clickable profile summary linking to `/app/account` (full name, configurable role badge, assigned department codes), `ThemeToggle`, and Sign out form (`POST /logout`).

---

## 3. UI Primitives (`src/lib/components/ui/`)

All pages compose the shared primitives:
- `Button`, `Input`, `Textarea`, `Select`, `Field`, `Card`, `Badge`, `Table` (`{#snippet head()}` + `{#snippet body()}`), `Modal`, `Alert`, `PageHeader` (`{#snippet meta()}` + `{#snippet actions()}`), `Icon` (`<script module lang="ts">` for `IconName`), `ThemeToggle`.
- **Single status & priority mapping (`src/lib/ui/status.ts`):**
  - Statuses: `new` ("New"), `assigned` ("Assigned"), `in_progress` ("In progress"), `waiting_on_requester` ("Waiting on requester"), `resolved` ("Resolved").
  - Priorities: `low`, `normal`, `high`, `urgent`.
  - Account statuses: `active`, `pending`, `disabled` (`ACCOUNT_STATUS_BADGE_MAP`).

---

## 4. Key Screen Patterns

- **`/login` & `/activate`:** Single-column `PublicShell` (`narrow`). `/login` accepts Email or Unique ID with password show/hide toggle and link to `/activate`. `/activate` verifies ID + Activation Code, optional email, password + confirmation, privacy consent, and optional Turnstile.
- **`/app/tickets/new`:** Cascading **Department → Category** selects (Category disabled until Department chosen), Subject, Description, client-side image resize + preview thumbnails (up to 3), direct signed-URL upload + finalize, then redirects to `/app/tickets/[ref]`.
- **`/app/tickets/[ref]`:** Adaptive 8/4 desktop split:
  - Left column: Description, signed image thumbnails, chronological Conversation thread (distinct visual styling & text badges for `System`, `Requester`, department replies, and `Internal note — hidden from requester`), and in-app composer (defaults to **Internal note** for handlers; public reply only for requesters).
  - Right column: Ticket Info card, **Manage ticket** form (handlers only: filtered status transitions, priority, department-scoped assignee with inactive-assignee preservation, required message for `waiting_on_requester`, optional note for `resolved`), collapsible **Transfer department** card (`tickets.transfer`), and **Activity history** (`audit_logs`, department staff only).
- **`/app/admin/*`:** Consistent create-card + filterable list pattern with safe remove controls (permanent `Remove` button shown only when an item has 0 linked records; `Archive`/`Activate` always available to preserve ticket history). `/app/admin/users` includes tabbed **User accounts** and **Activation directory** (single add + bulk CSV import + one-click CSV download of generated one-time activation codes).
