# Oliver Suites portal clone

A local, working copy of the Oliver Suites Goodlord portal (lettings management). It was built by crawling the live site and recording its API responses, which seed a local SQLite database.

It has the three account types of the original. Each one only sees its own pages, and any other account's URL shows "Page not found".

| Account | Home page | Main features |
|---|---|---|
| Agent | `#/company/glaBPYGy06/agent_home` | Dashboard, landlords, properties and certificates, tenancies, applications, referencing, utilities, rent protection, company settings, search |
| Tenant | `#/tenant_home` | Tenancy overview and documents, action centre, application wizard, broadband offers, guarantor request, settings |
| Landlord | `#/landlord-hub/home` | Action centre (sign rental contract), property portfolio, property detail (overview, tenancies, terms of business, utilities), insurance and certificate uploads, settings |

The sign-in page lets you choose an account type. There are no passwords: each account type signs in as the demo user captured for it.

## Stack

- **Frontend:** React 19, React Router 7 (hash routing), react-icons, built with Vite 8.
- **Backend:** Express 5, with SQLite through Node's built-in `node:sqlite` (no native module to install).
- **Requirements:** Node.js 22.13 or newer (Node 26 is used in development).

## Setup

```bash
npm install
npm run seed     # optional: (re)create data/app.db from data/seed*.json
npm run dev      # API on :3001 + Vite on :5173
```

Open http://localhost:5173 and pick an account type. The database is created and seeded automatically on first start. `npm run seed` resets it, discarding any changes made in the app.

| Script | What it does |
|---|---|
| `npm run dev` | API (auto-reload) and Vite dev server together |
| `npm run build` | Build the frontend into `dist/` |
| `npm run server` | Run the API alone; it also serves `dist/` if it exists |
| `npm run seed` | Reset the database from the seed files |

## Project layout

```
server/
  index.js            Express app: auth, agent API, generic CRUD (/api/:resource), serves dist/
  auth.js             Role cookie (gl_role), requireRole guard, /api/auth/login|logout|me
  db.js               SQLite document store (one table per resource + kv table)
  seed.js             Loads data/seed.json (agent) and data/seed-<role>.json
  routes/tenant.js    /api/tenant/*   (tenant only)
  routes/landlord.js  /api/landlord/* (landlord only)
src/
  main.jsx            All routes, grouped per account type
  auth/               Session context, sign-in page, role guards
  components/         Shared UI (Page, Card, Tabs, DataTable, Modal, ...) and the agent layout
  pages/              Agent pages
  tenant/             Tenant layout and pages
  landlord/           Landlord layout and pages
  lib/api.js          fetch helper, useApi hook, formatters
data/                 Seed data captured from the live site (app.db is generated, not committed)
tools/                Crawlers used to capture the data (see below)
```

To add a page, create a component, add a `<Route>` inside the right `RoleRoutes` block in `src/main.jsx`, and add an endpoint behind that role's guard in `server/`.

## Production

`npm run build`, then run `PORT=80 node server/index.js`. A single process serves both the pages and the API.

The current server (`/home/landlord`) runs as a systemd service. To update it, push to `main`, then:

```bash
npm run build
rsync -az --delete -e "ssh -i ~/.ssh/viettel" dist/ root@139.59.246.72:/home/landlord/dist/
ssh -i ~/.ssh/viettel root@139.59.246.72 \
  'cd /home/landlord && git pull && npm ci --omit=dev && systemctl restart landlord'
```

Add `node server/seed.js --reset` before the restart to reset the data. Logs: `journalctl -u landlord -f`.

## Re-capturing data from the live site

The tools in `tools/` drive a signed-in Chrome over the DevTools protocol.

1. Enable `chrome://inspect/#remote-debugging`.
2. Sign in to the right account in an existing tab. Sessions are tab-scoped, so the crawler attaches to that tab.
3. Run the crawler for the account type:
   - Agent: `tools/crawl-more.mjs` and `tools/bulk-more.mjs`, then `tools/merge_seed.py`.
   - Tenant: `ATTACH=goodlord node tools/crawl-role.mjs <out> /tenant_home`, then `tools/extract_role.py`.
   - Landlord: `ORIGIN=https://app.goodlord.co ATTACH=goodlord node tools/crawl-landlord.mjs <out>`, then `tools/extract_landlord.py`.
4. Run `npm run seed`.
5. Turn remote debugging off again.

## Data warning

`data/seed*.json` contains real personal data of landlords and tenants (names, emails, phone numbers, addresses). There is no real authentication: anyone who can reach the app can open every account type. Keep the repository and any deployment private.
