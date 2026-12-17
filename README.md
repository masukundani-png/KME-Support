# KME Support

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
