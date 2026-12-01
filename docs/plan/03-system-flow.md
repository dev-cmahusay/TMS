# 03 — System Flow

## Components and Trust Boundaries

| Zone | What runs there | Trust |
| --- | --- | --- |
| **Browser** | SvelteKit pages, Zod client UX validation, canvas image resize, direct upload to signed URLs, optional Turnstile widget on `/activate` | **Untrusted.** Every submission is re-validated on the server. |
| **Cloudflare Worker** (`+page.server.ts`, `hooks.server.ts`, `$lib/server/*`) | Form actions, loaders, permission checks, rate limiting, activation verification, signed upload URLs, magic-byte checks, in-app notification fan-out | **Trusted.** Holds `SUPABASE_SERVICE_ROLE_KEY` and optional `TURNSTILE_SECRET_KEY`. |
| **Supabase** (Postgres, Auth, Storage — Singapore) | Schema, permission-based RLS, composite FKs, triggers, private storage bucket | **Trusted, last line of defense.** RLS + triggers enforce isolation (including hiding internal notes and cross-department privacy) even if app code errs. |
| **External services** | Optional Cloudflare Turnstile (on `/activate`), Sentry | Trusted for single purpose; non-critical failures degrade gracefully. |

Two Supabase clients on the server:

- `locals.supabase` — per-request client with user session cookies (`anon` key + user JWT). Used for **all authenticated user reads and writes** so RLS applies.
- `getSupabaseAdmin()` in `src/lib/server/supabase-admin.ts` — `service_role`. Used **strictly** for:
  - Resolving Unique ID → Auth email during `/login`
  - `/activate` roster verification, rate limiting (`check_rate_limit`), and Auth user creation
  - Admin user creation & password resets in `/app/admin/users`
  - Issuing signed upload URLs and finalizing/verifying image attachments
  - Inserting system messages (`author_id = null`) and `notifications` rows
  - Loading eligible active department handlers for assignment dropdowns

## Where Validation & Enforcement Happen

| Check | Browser | Worker | Database / Storage |
| --- | --- | --- | --- |
| Input schemas (tickets, users, depts, roles, categories) | Shared Zod schemas (UX) | **Same Zod schemas (authoritative)** | CHECK constraints & unique indexes |
| Department ↔ Category match | Cascading dropdown | Explicit active + dept check | Composite FK `tickets_dept_category_fkey (department_id, category_id)` |
| Role / Permission guards | `AppShell` hides links | `requirePermission()` / `canHandleDepartment()` | RLS `has_permission()`, `my_department_ids()`, triggers |
| Internal note secrecy | Hidden in requester view | — | **RLS `ticket_messages_select` (`is_internal = false` for requesters)** |
| Cross-department privacy | Separate My Tickets vs Queue | Per-ticket department check | **RLS `is_ticket_staff()` checks ticket's `department_id`** |
| Status transitions & assign/transfer rules | Filtered dropdown options | `resolveTicketUpdate()`, `canAssignTarget()` | Trigger `tickets_before_update` |
| Optimistic concurrency | Hidden `expected_updated_at` | `UPDATE ... WHERE updated_at = $expected` | `updated_at` refreshed on update |
| Image upload integrity | Accept list, resize, 5 MB check | **Finalize: download + magic-byte check** | Bucket MIME/size limit + `enforce_max_attachments` trigger |
| Account activation brute-force | Optional Turnstile | `checkActivationRateLimits` + SHA-256 code hash | `rate_limits` RPC + unique claimed constraint |
| Output escaping | Svelte default escaping (no `{@html}`) | Plain text storage | — |

## Sequence 1 — Account Activation (`/activate`)

```mermaid
sequenceDiagram
    autonumber
    actor U as User browser
    participant W as SvelteKit /activate (Worker)
    participant DB as Supabase Postgres (service role)
    participant A as Supabase Auth Admin

    U->>W: POST external_id, claim_code, optional email, password, consent
    W->>DB: rpc check_rate_limit(ip) & check_rate_limit(external_id)
    W->>W: Validate activateAccountSchema & compute sha256("claim:" + normalizedCode)
    W->>DB: SELECT from account_directory WHERE ilike(external_id)
    alt Missing, already claimed, or hash mismatch
        W-->>U: 400 generic invalid/already-activated error
    end
    W->>A: createUser(email or synthesized id.<slug>@users.tms.local, password, email_confirm=true)
    W->>DB: upsert profiles + optional user_departments + mark account_directory claimed + audit_logs
    W->>A: signInWithPassword -> set session cookies
    W-->>U: 303 Redirect /app
```

## Sequence 2 — Ticket Creation & Department Notification (`/app/tickets/new`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Requester browser
    participant W as SvelteKit action ?/create
    participant DB as Supabase Postgres (user session, RLS)
    participant DBA as Supabase Postgres (service role)
    participant ST as Supabase Storage

    U->>W: POST department_id, category_id, subject, description, declared_uploads
    W->>W: requirePermission('tickets.create') & validate createTicketSchema
    W->>DB: Verify active department & matching active category
    W->>DB: INSERT tickets (requester_id=auth.uid(), status='new') RETURNING id, ref
    W->>DBA: INSERT system message ("Ticket created and routed to <Dept>")
    W->>DB: INSERT audit_logs ('ticket.created')
    W->>DBA: INSERT notifications for active members of department
    opt Images declared (1-3)
        W->>ST: createSignedUploadUrl(tickets/{id}/{uuid}.{ext})
    end
    W-->>U: { created: true, ref, ticketId, uploads[] }
    opt Images uploaded
        U->>ST: PUT resized blobs to signed upload URLs
        U->>W: POST ?/finalize (ticket_id, paths[])
        W->>DBA: Verify ownership, 30-min window, magic bytes -> INSERT ticket_attachments
    end
    U->>U: Navigate to /app/tickets/[ref]
```

## Sequence 3 — In-App Two-Way Communication (`/app/tickets/[ref]`)

```mermaid
sequenceDiagram
    autonumber
    actor H as Department Handler
    actor R as Requester
    participant W as SvelteKit /app/tickets/[ref]
    participant DB as Supabase Postgres (user session, RLS)
    participant DBA as Supabase Postgres (service role)

    H->>W: POST ?/update (status=waiting_on_requester, reply_body)
    W->>DB: UPDATE tickets WHERE id=$id AND updated_at=$expected
    W->>DB: INSERT ticket_messages (is_internal=false)
    W->>DBA: INSERT notification for requester_id
    R->>W: GET /app/tickets/[ref]
    W->>DB: Mark unread notifications for this ticket read; SELECT ticket + non-internal messages
    R->>W: POST ?/reply (body)
    W->>DB: INSERT ticket_messages (is_internal=false)
    W->>DB: UPDATE tickets SET status='in_progress' (auto-resume from waiting_on_requester)
    W->>DBA: INSERT notification for assignee (or department members)
```
