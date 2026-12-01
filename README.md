# General Multi-Department Ticket Management System (TMS)

A mobile-first, multi-department Ticket Management System for schools, SMEs, and organizations (SvelteKit + Tailwind CSS v4 + Supabase + Cloudflare Workers + Zod).

- **Multi-department routing:** Authenticated users submit tickets to any active department with department-scoped categories, and authorized staff can transfer misrouted tickets between departments.
- **Account-based & 100% in-system communication:** Every user has an account (hybrid ID + one-time activation code self-onboarding and admin account management). All replies, internal department notes (hidden from requesters via Postgres RLS), and notifications stay inside the portal — no outbound email dependency.
- **Fully admin-configurable:** Departments, categories, and roles/permissions are all managed from inside the UI without code changes.

See [AGENTS.md](./AGENTS.md) for stack, security rules, and conventions, [docs/runbook.md](./docs/runbook.md) for deployment and operations, and `docs/plan/` for the complete system specification.

## Commands

```bash
npm install            # install dependencies
npm run dev            # local dev server
npm run check          # type-check (svelte-check)
npm run test           # unit tests (Vitest)
npm run build          # production build
npm run test:e2e       # Playwright E2E tests (requires build)
npx wrangler deploy    # deploy to Cloudflare Workers
supabase start         # local Supabase
supabase db reset      # apply migrations + seed locally
npx supabase db push --remote   # push migrations to linked Supabase project
supabase gen types typescript --local > src/lib/database.types.ts
```
