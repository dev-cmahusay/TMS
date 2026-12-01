# Operations Runbook — Ticket Management System (TMS)

Free-tier deployment, administration, onboarding, monitoring, and backup procedures for a general multi-department Ticket Management System.

---

## 1. Initial Setup & Deployment

### 1.1 Supabase (Free Tier, Singapore)

1. Create a new Supabase project in the **Singapore (`ap-southeast-1`)** region.
2. Disable direct public sign-ups: **Authentication → Providers → Email → Allow new users to sign up = OFF** (account activation runs securely through the server action using `service_role`).
3. Push migrations from your machine:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push --remote
   ```
4. Optionally seed starter departments and categories by running `supabase/seed.sql` in the SQL Editor (idempotent; admins can edit or remove them anytime inside the app).

### 1.2 Create the First System Admin Account

1. In Supabase Dashboard: **Authentication → Users → Add user → Create new user** (check **Auto Confirm User**).
2. Assign that user to the seeded **System Admin** role in SQL Editor (replace the email):
   ```sql
   update public.profiles
   set
     role_id = (select id from public.roles where lower(name) = 'system admin' limit 1),
     full_name = 'System Administrator',
     status = 'active'
   where id = (select id from auth.users where email = 'admin@organization.org');
   ```
3. Create at least a **second System Admin** inside `/app/admin/users` so no single person is a bottleneck.

### 1.3 Cloudflare Turnstile (Optional)

Turnstile is optional and applies only to the public `/activate` page if `PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are configured. Rate limiting in Postgres is always active.

### 1.4 Cloudflare Workers Deploy

1. Set public vars in `wrangler.toml` or Cloudflare Dashboard (`PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, optional `PUBLIC_TURNSTILE_SITE_KEY`, `RATE_LIMIT_IP_PER_HOUR`, `RATE_LIMIT_ID_PER_HOUR`, `SENTRY_DSN`).
2. Set secrets via Wrangler (never commit `.env`):
   ```bash
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   ```
3. Build and deploy:
   ```bash
   npm run check && npm run test && npm run build
   npx wrangler deploy
   ```

---

## 2. Monitoring (Free Tier)

- **UptimeRobot (Free):** Create an HTTP(S) monitor on `https://<your-host>/health` every **5 minutes**. Expect status `200` and keyword `ok`.
- **Sentry (Developer Free):** Add `SENTRY_DSN` in Cloudflare env vars. Do not log ticket descriptions, message bodies, or secrets.

---

## 3. Day-to-Day Administration (All Inside the App)

- **Configure Departments:** `/app/admin/departments` — add, rename, reorder, archive, or delete unused departments.
- **Configure Categories:** `/app/admin/categories` — add, rename, reorder, archive, or delete unused categories per department.
- **Configure Roles & Permissions:** `/app/admin/roles` — create custom roles, toggle atomic permissions, set the default requester role, or remove unused roles.
- **Onboard Users (Roster Activation):** `/app/admin/users` → **Account Directory** → add or CSV-import IDs (`external_id, full_name`) → download the generated one-time Activation Codes and distribute them. Users activate at `/activate` with their ID + Activation Code and choose their own password.
- **Create Staff/Admins Directly:** `/app/admin/users` → **Add user** (sets an initial temporary password with forced password change on first login), assign role and department(s).
- **Disable a Departed User:** `/app/admin/users` → set Status to **Disabled** → Save. Their next request immediately ends their session while preserving ticket history.

---

## 4. Weekly Backup & Restore Drill

Supabase Free does not include automatic daily backups. Run weekly:

```bash
npx supabase db dump --linked --file backup-$(date +%Y-%m-%d).sql
```

Store the `.sql` file in a restricted admin drive folder and keep at least the last 4 weekly dumps. Test restoring into a local or staging project quarterly.
