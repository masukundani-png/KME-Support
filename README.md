# KME Support

**Live demo:** https://masukundani-png.github.io/KME-Support/ (sample data in your browser)  
**Portfolio:** https://masukundani-png.github.io/

Tickets, complaints and service requests with response deadlines. Part of the KME business suite: it shares sign-in with the other KME apps and shares ticket counts with them.

## What it does

- **Tickets** of three kinds (ticket, complaint, service request) with a priority and a deadline: urgent 4 hours, high 8, normal 24, low 72. Complaints are never allowed longer than 24 hours.
- **Workflow**: open, in progress, waiting on customer, resolved, closed. A ticket must be assigned before work starts, and resolving needs a note on what was done. A resolved ticket can be reopened, which restarts its clock. Closed tickets are final.
- **Conversation**: comments on each ticket, with internal notes that are marked as staff-only and never published to other apps.
- **Measures**: open, unassigned, past deadline, open complaints, share resolved within deadline and average resolution time.
- **Customers**: add them by hand, or import the account names that KME CRM has shared.

## How it connects

KME apps are served from the same origin, so they share browser storage. Sign in once and you are signed in everywhere. This app publishes `support` (ticket number, customer, type, priority, status and deadlines, no descriptions or notes) through `src/lib/kmeSuite.ts`, an identical copy in every KME repo. It reads the `crm` feed for the customer import. KME BI reads the ticket feed and reports open tickets and any past deadline.

This is demo infrastructure: data stays in the browser. Replace the function bodies in `kmeSuite.ts` and `src/store.ts` with Supabase calls to go live. Demo accounts: `owner@kme.app` or `manager@kme.app`, password `demo1234`.

## Develop

```bash
npm install --legacy-peer-deps
npm run dev      # http://localhost:3000
npm test         # workflow, deadline and measure rules
npm run lint     # type check
npm run build
```

The business rules are pure functions in `src/support.ts`, covered by `tests/support.test.ts`.

## Deploy

`.github/workflows/pages.yml` builds with `VITE_BASE=/KME-Support/` and publishes to GitHub Pages. In the repo settings choose Pages, then source GitHub Actions. Pages on a private repository needs a plan that supports it.

## Live mode with Supabase (real accounts and server storage)

With no keys this app runs as a demo: data and sign-in live in the browser. With a Supabase project it uses real accounts and keeps data on the server, so everyone sees the same records.

**Not yet tested against a real Supabase project.** The SQL (tables, row-level security, triggers) is tested locally against Postgres in `supabase/tests/policies.check.mjs`; the browser code is unit-tested with a fake client. Try it with test data first.

1. Create a project at supabase.com. In Authentication, turn on email sign-in and set the Site URL to `https://masukundani-png.github.io`.
2. In the SQL editor run, in order: `supabase/migrations/0001_profiles.sql`, then the file for this app (`0002_*.sql`). Both are safe to run again. Use the same Supabase project for KME Support and KME Documents so one account works in both.
3. In Authentication, add the users. Everyone starts as **Manager**. Make the first Owner in the SQL editor:
   `update public.profiles set role = 'Owner' where email = 'you@example.com';`
   After that only an Owner can change roles.
4. In this repository open Settings, Secrets and variables, Actions, Variables, and add `VITE_SUPABASE_URL` (Project URL) and `VITE_SUPABASE_ANON_KEY` (the anon / publishable key). Re-run the Pages workflow.
5. The anon key is meant to be public: what each person can do is decided by row-level security in the database. Never put the service_role key in this app or in GitHub variables.

What the database enforces for this app, whatever the browser sends: support_customers, support_tickets and support_comments are readable only by signed-in staff; the author, status and deadline fields are set by the server; status moves follow the same rules as the app; closed tickets cannot be changed; comments cannot be edited or deleted.

Other KME apps still use the demo sign-in. Signing in here does not sign you in to them yet.
