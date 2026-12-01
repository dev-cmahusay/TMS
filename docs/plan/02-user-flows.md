# 02 — User Flows and Screens

Use case IDs refer to [01-use-cases.md](01-use-cases.md). Visual design comes from `design-system/tms/` and [07-frontend-design.md](07-frontend-design.md).

## Flow 1 — Account Activation & Sign-In (UC-01, UC-02)

```mermaid
flowchart TD
    A["User visits / or /app/... signed out"] --> B["Redirect to /login"]
    B --> C{"Has active account?"}
    C -- No --> D["Opens /activate"]
    D --> E["Enters ID number + Activation Code + optional Email + Password + Consent"]
    E --> F{"Turnstile (if enabled) & Rate limit OK?"}
    F -- No --> F1["Show error (400 / 429)"] --> D
    F -- Yes --> G{"Unclaimed directory match & SHA-256 code hash OK?"}
    G -- No --> G1["Generic error: invalid ID/code or already activated"] --> D
    G -- Yes --> H["Create Auth user + profile + default role/dept; mark claimed; sign in"] --> J
    C -- Yes --> I["Enters Email or ID number + Password"]
    I --> I1{"Credentials OK & profile active?"}
    I1 -- No --> I2["Show error"] --> B
    I1 -- Yes --> J{"must_change_password?"}
    J -- Yes --> K["Redirect /app/account?force_password=1"]
    J -- No --> L{"Has dashboard.view?"}
    L -- Yes --> M["Dashboard /app"]
    L -- No --> N["My Tickets /app/my-tickets"]
```

## Flow 2 — Multi-Department Ticket Submission (UC-03)

```mermaid
flowchart TD
    A["Signed-in user opens /app/tickets/new"] --> B["Select active Department"]
    B --> C["Category dropdown filters to Department's active categories"]
    C --> D["Enter Subject, Description, optional 0-3 images"]
    D --> E["Browser validates with createTicketSchema & resizes images (1600 px)"]
    E --> F["POST ?/create (authenticated session + RLS)"]
    F --> G["Insert ticket + system message + audit log + notify dept members"]
    G --> H{"Declared images?"}
    H -- Yes --> I["PUT resized images to signed URLs -> POST ?/finalize (magic-byte verify)"]
    I --> J["Navigate to /app/tickets/[ref]"]
    H -- No --> J
```

## Flow 3 — In-App Two-Way Ticket Handling & Transfer (UC-04, UC-05, UC-06)

```mermaid
flowchart TD
    A["Viewer opens /app/tickets/[ref]"] --> B["Auto-mark unread notifications for this ticket as read"]
    B --> C{"Viewer role on THIS ticket's department?"}
    C -- "Requester only" --> D["View details, attachments, public messages (NO internal notes)"]
    D --> D1{"Action"}
    D1 -- "Post reply" --> D2["Insert is_internal = false; if waiting_on_requester -> auto in_progress; notify assignee/dept"]
    D1 -- "Reopen (if resolved)" --> D3["resolved -> in_progress; system message + audit + notify dept"]
    C -- "Department handler" --> E["View details, attachments, all messages + internal notes, controls, audit history"]
    E --> E1{"Action"}
    E1 -- "Update status/priority/assignee" --> E2["Optimistic lock check -> save -> audit -> notify requester/assignee"]
    E1 -- "Internal note" --> E3["Insert is_internal = true (hidden from requester via RLS)"]
    E1 -- "Reply to requester" --> E4["Insert is_internal = false + notify requester in-app"]
    E1 -- "Transfer department" --> E5["Move to target dept + category, reset assignee=null & status=new, notify target dept & requester"]
```

## Screen List

| Screen | Route | Purpose | Required Access |
| --- | --- | --- | --- |
| Root redirect | `/` | Redirects to `/app` (signed in) or `/login` (signed out) | Public |
| Sign in | `/login` | Sign in via Email or Unique ID + Password | Public |
| Activate account | `/activate` | Verify ID + one-time Activation Code and set own password | Public |
| Privacy notice | `/privacy` | Data Privacy Act (RA 10173) notice | Public |
| Health check | `/health` | Lightweight DB ping (`rpc('health_check')`) | Public |
| Account | `/app/account` | View profile, role, assigned departments; change password | Any active user |
| New ticket | `/app/tickets/new` | Cascading Department → Category form + up to 3 images | `tickets.create` |
| My tickets | `/app/my-tickets` | Tickets submitted by current user (status & dept filters) | Any active user |
| Notifications | `/app/notifications` | In-app notification inbox + mark read / mark all read | Any active user |
| Ticket detail | `/app/tickets/[ref]` | Adaptive requester/handler view, two-way thread, transfer | Ticket requester or dept staff |
| Dashboard | `/app` | Department-scoped open stats, 30d avg resolution, dept/handler breakdown | `dashboard.view` (else redirects to `/app/my-tickets`) |
| Department queue | `/app/tickets` | Department-scoped ticket list with dept/status/mine filters | `tickets.view_department` or `tickets.view_all` |
| Workload | `/app/workload` | Unassigned queue + handler capacity assignment board | `tickets.assign` |
| Admin: Departments | `/app/admin/departments` | Add, edit, reorder, archive/activate, remove unused departments | `admin.departments` |
| Admin: Categories | `/app/admin/categories` | Per-department category manager (add, rename, reorder, archive/remove) | `admin.categories` |
| Admin: Roles | `/app/admin/roles` | Custom role + atomic permission matrix editor, default role selector | `admin.roles` |
| Admin: Users & Directory | `/app/admin/users` | Manage users/roles/departments, password reset, CSV activation directory | `admin.users` |
| Admin: Audit log | `/app/admin/audit` | Searchable immutable activity log across all entities | `admin.audit` |
