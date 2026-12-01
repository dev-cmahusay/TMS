# 06 — Risks and Operational Notes

## Key Risks & Mitigations

| # | Risk | What could go wrong | Mitigation / Fallback |
| --- | --- | --- | --- |
| **R1** | **Supabase Free pauses & has no automatic backups** | Free projects pause after ~1 week of inactivity. No automatic daily backups. | UptimeRobot pings `/health` (`rpc('health_check')`) every 5 minutes. Run weekly `npx supabase db dump --linked` to restricted admin storage (see [runbook.md](../runbook.md)). |
| **R2** | **Activation code exposure or brute force** | Someone guesses an ID + Activation Code at `/activate` to hijack an unclaimed account. | Random 8-char alphanumeric codes (never using ID as password), stored only as SHA-256 hashes; hourly rate limiting by IP and by ID (`rate_limits` RPC) + optional Cloudflare Turnstile; generic errors prevent ID enumeration. |
| **R3** | **Admin self-lockout or empty admin permissions** | An admin accidentally removes `admin.roles`/`admin.users` or disables the last admin account. | Enforced at both UI and Postgres trigger layers (`profiles_before_update_trg` and `role_permissions_before_delete_trg`). Recommend maintaining at least 2 System Admin accounts. |
| **R4** | **Data Privacy Act (RA 10173)** | Storing user profiles, tickets, and photos on Supabase Singapore. | Updated `/privacy` notice with explicit consent checkbox on `/activate`; strict RLS (requesters cannot list other users or read internal department notes; private storage bucket with 600 s signed URLs). |
| **R5** | **Browser image resize on low-memory phones** | Large 12–48 MP photos can fail canvas resize on older phones. | 25 MB input cap; friendly per-file error; ticket can still be submitted without images. |
| **R6** | **PostgREST ambiguous FK embeds** | `tickets` has both `tickets_category_id_fkey` and composite `tickets_dept_category_fkey` pointing to `categories`. | All Supabase `.select()` queries on `tickets` explicitly specify `categories!tickets_category_id_fkey(...)` and `departments!tickets_department_id_fkey(...)`, and log non-404 PostgREST errors. |
| **R7** | **Legacy tickets migrated from pre-account MVP** | Pre-redesign tickets have `requester_id IS NULL`. | Enforced via `CHECK (requester_id IS NOT NULL) NOT VALID` so legacy rows stay readable by department staff (`Legacy requester`) while every new ticket requires an authenticated `requester_id`. |

*(Note: Previous MVP Risk R1 — needing a paid verified email domain for Resend — has been **eliminated** by moving all communication inside the system.)*

## Explicitly Out of Scope (Until Requested)

- Multi-tenant SaaS workspaces (single organization per deployment)
- SLA timers & escalation rules
- Outbound email / SMS / Viber notifications and inbound email-to-ticket
- Realtime WebSockets (lists and notification badges refresh on page navigation/load)
- Self-service email password reset (admins reset forgotten passwords in `/app/admin/users` with `must_change_password = true`)
- Image attachments on follow-up replies (attachments are currently supported on ticket creation, up to 3 per ticket)
- Per-department distinct roles for the same user (current model: one configurable role per user + multi-department memberships)
- Configurable priorities table (priorities remain fixed `low`/`normal`/`high`/`urgent`, while departments, categories, and roles are fully configurable)
