# Smart Props

One app that runs the lettings portals of many agencies. Each agency has its own address, its own data and its own agent accounts; they only share the code.

| Address | What it is |
|---|---|
| `smartprop.ai/admin` | Platform dashboard: add, edit, suspend and delete agencies, and manage each agency's admins (not its other agents or its data) |
| `<agency>.smartprop.ai` | The agency's portal for its agents, tenants and landlords |
| `<agency>.smartprop.ai/admin` | The agency's admin page: its agents, admins and super admins |
| any other subdomain | Not found |

A new agency works as soon as it is created in the dashboard. The portal started as a copy of the Oliver Suites Goodlord portal, which is now the first agency (`oliversuites`).

Each agency has three account types. Each one only sees its own pages, and any other account's URL shows "Page not found".

| Account | Home page | Main features |
|---|---|---|
| Agent | `#/company/main/agent_home` | Dashboard, landlords, properties and certificates, tenancies, applications, referencing, utilities, rent protection, terms of business, rent received, company settings, search |
| Tenant | `#/tenant_home` | Tenancy overview and documents, action centre, application wizard, signing the agreement, broadband offers, guarantor request, settings |
| Landlord | `#/landlord-hub/home` | Action centre (sign rental contract and terms of business), property portfolio, property detail (overview, tenancies, terms of business, utilities), insurance and certificate uploads, settings |

## Signing in

- **Tenants and landlords** sign in with their email and a password, or with Google or Facebook. They choose the password through a link emailed to them (for this Gmail must be connected, see Email), which also replaces a forgotten one. The email address must match the one on a tenant or landlord record. Anyone else gets no access. If they used Google or Facebook, a sign-in request appears for agents on the Home, Landlords and Tenancies pages to approve or decline. Each person sees only their own data.
- **Agents** sign in with their own username or email and password. All agents of an agency share its landlords, tenants and properties. At `/admin`, admins also manage the agents' accounts, and super admins choose the agency's admins and super admins. There is always at least one super admin. Super admins also set the site's logo, colours and layout there, under Appearance, and its contact and legal details under Site details (empty ones aren't shown). A password set by someone else, or shorter than 10 characters, must be replaced at the next sign-in. Account changes are logged for a year, and the agency's admins can see the log.

To turn on a provider, copy `.env.example` to `.env` and fill in its id and secret; the file explains where to get them and which redirect address to register. A button appears only for providers that are set up.

## How a tenancy moves on

1. **Draft → Sign up:** when the first email to the tenants is sent.
2. **Sign up → Referencing:** when every tenant has finished their application in the portal.
3. **Referencing → Final signing:** the agent decides, and uploads the tenancy agreement under Documents. Nobody can sign before that.
4. **Final signing → Ready to execute:** when the landlords and all tenants have signed. A signed agreement can't be replaced; setting the status back clears the signatures.
5. **Complete:** the agent executes the contract, which also adds the move in.

An agent can still set any status by hand. Whether a property is occupied, a policy has expired or a tenancy is ending soon is worked out from the dates each time (`server/tenancies/lifecycle.js`).

Applications have a public form (`#/apply/<token>`) that agents email or copy. Rent payments, references, utility moves and rent protection are records only: no money moves, and no supplier or insurer is contacted.

## Emails to tenants

Creating a tenancy sends nothing. On its page the agent clicks **Contact tenants**, checks the details and the list of documents that tenants in England must get (`server/tenancies/documents.js`), and sends the first email with those documents attached. The agency's own Tenancy Guide is added once, under Manage branch > Tenant documents; without it tenants get a link to the GOV.UK guide. Later emails tell each tenant their next step (`nextStep` in `server/tenancies/lifecycle.js`): application, reference form, signing, first payment. The tenancy page shows the result for each tenant.

 Emails are sent from a Gmail account through the Gmail API, because the server's host blocks SMTP. To set it up:

1. In the Google Cloud project used for social login, enable the Gmail API, add the `gmail.send` scope, and publish the app (in Testing, access ends after 7 days).
2. Add `<OAUTH_ORIGIN>/api/gmail/callback` to the client's authorised redirect URIs.
3. In each agency, sign in as an agent, open Manage branch > Integrations, click **Connect Gmail**, then **Send a test email**.

The connection is stored encrypted with a key made from `GOOGLE_CLIENT_SECRET`. Changing that secret, or the Gmail password, means connecting again.

Other services (`server/payments/connections.js`, for now Stripe) work the same way: an agency admin adds a test key and later a live key under Manage branch > Integrations and chooses which one is in use. The keys are encrypted with `CONNECTIONS_SECRET`, or `GOOGLE_CLIENT_SECRET` when that is not set. A test payment never changes a tenancy.

## Local sign-in

To test locally without a provider, `node tools/dev-session.mjs oliversuites tenant <email>` prints a session cookie for your local database.

## Stack

- **Frontend:** React 19, React Router 7 (hash routing), react-icons, built with Vite 8.
- **Backend:** Express 5, with SQLite through Node's built-in `node:sqlite` (no native module to install).
- **Requirements:** Node.js 22.13 or newer (Node 26 is used in development).

## How agencies are kept apart

- `server/platform/agencies.js` looks up the agency from the host name. Unknown or suspended ones stop there with a 404.
- The request then runs inside `runAs(agency)`. `db` and `repo` use that agency's own SQLite file, and throw outside of `runAs`.
- Sessions are stored in the agency's file, so a cookie from one agency is useless at another.
- Files: `data/platform/platform.db` (list of agencies) and `data/platform/agencies/<id>.db`. Deleted agencies are moved to `data/platform/deleted/`.

## Setup

```bash
npm install
cp .env.example .env   # set PLATFORM_ADMIN_USERNAME, and PLATFORM_ADMIN_PASSWORD_HASH from `npm run hash-password`
npm run seed           # creates the agency "oliversuites" from data/seed*.json, or resets its data
npm run dev            # API on :3001 + Vite on :5173
npm test
```

- http://localhost:5173/admin: platform dashboard
- http://oliversuites.localhost:5173: the agency (username `agent`, password `agent-local`), and `/admin` for its admin page

## Project layout

```
shared/                 Used by both sides: tenancy rules (tenancy.js), theme, application form options
server/
  index.js              Starts the server; app.js picks the site and lists every API in order
  seed.js               Loads data/seed.json (agent) and data/seed-<role>.json
  core/                 No business rules: database (db, schema, search), fail() and tx() (http), checks for
                        requests (validate), dates and money (format), passwords, encryption (secrets), audit log
  platform/             Agencies and the platform dashboard (smartprop.ai only)
  auth/                 Sessions, Google/Facebook, tenants' and landlords' passwords, agent accounts, agency admin
  agency/               Company details, branding, dashboard numbers, record details, CSV exports, products
  records/              Generic create/update/delete (/api/:resource): one file per resource in rules/,
                        links between records, filters, uploaded files and documents
  tenancies/            lifecycle.js (what a tenancy is today, and its next step), building one from the form, people,
                        offers, rent, required documents, public application form, activity log, test services
  references/           Reference form, referees, the agent's decision, report; standalone.js: outside a tenancy
  letters/              Templates, PDF and the tenancy agreement
  email/                gmail.js sends, messages.js has the texts, log.js keeps what was sent, notify.js tells the agency
  payments/             Keys of outside services (connections), Stripe, move-in payments
  ask/                  Ask SmartProp: the model, what it may look up, links in answers
  routes/tenant/        /api/tenant/*   (tenant only)
  routes/landlord/      /api/landlord/* (landlord only)
src/
  main.jsx              Picks the app for the address: Portal, admin/ or platform/
  Portal.jsx            All portal routes, grouped per account type
  agent/                Agent pages, in folders per subject
  tenant/  landlord/    Their layout and pages; common.jsx has what those pages share
  public/               Forms without sign-in (application, referee)
  admin/  platform/     Agency admin page and platform dashboard
  auth/                 Session context, sign-in page, role guards
  components/           Shared UI (ui.jsx: Page, Card, Tabs, DataTable, Modal, ...), useAct / useSave,
                        crud/: add, edit and delete dialogs, one form per resource in specs/
  lib/                  fetch helper, useApi hook, formatters, theme
  styles/               CSS per subject; index.css sets the order
deploy/                 Caddy configuration of the server
test/                   Tests of the real server, on throwaway data
data/                   Seed data captured from the live site (platform/ is generated, not committed)
tools/                  Crawlers used to capture the data (see below)
```

### Where to change what

| To add | Do this |
|---|---|
| A page | A component in `src/<role>/`, and a `<Route>` in that role's `RoleRoutes` block in `src/Portal.jsx` |
| An agent API | `export function xRoutes(app)` in the folder of its subject, called in `server/app.js` above `crudRoutes` |
| A tenant or landlord API | A file in `server/routes/<role>/`, listed in its `index.js`. Look records up through `state.js` / `scope.js`, so nobody reaches someone else's |
| A field on a record | Its form in `src/components/crud/specs/`, and its rule in `server/records/rules/` |
| A resource | `RESOURCES` in `core/schema.js`, `SEARCH` in `core/search.js`, a file in `records/rules/` and a line in `records/index.js`; a form in `crud/specs/` |
| A column in an existing table | `migrate()` in `server/core/schema.js` |
| An outside service | A line in `PROVIDERS` in `server/payments/connections.js`, and its own file next to it |
| An email | Its text in `server/email/messages.js`, sent with `sendAndKeep` |

Before committing: `npm run format`, `npm run lint`, `npm test`.

## Production

Live at https://smartprop.ai (platform) and https://oliversuites.smartprop.ai.

The app (`/home/landlord`) runs as the systemd service `landlord` on internal port 3001. Its settings are in `/etc/landlord.env` (same names as `.env.example`). Caddy passes every `smartprop.ai` address to it (`deploy/smartprop.caddy`).

- **Super admin password:** run `npm run hash-password` in `/home/landlord`, put the line it prints in `/etc/landlord.env` in place of the old one, then `systemctl restart landlord`. This signs out all platform sessions.
- **DNS (Cloudflare):** `smartprop.ai` and `*.smartprop.ai` both point at the server, proxied, with SSL mode **Full**.
- **Google and Facebook:** the return addresses registered with them are on `OAUTH_ORIGIN`.

To update, push to `main`, then:

```bash
npm run lint && npm test && npm run build
rsync -az --delete -e "ssh -i ~/.ssh/viettel" dist/ root@139.59.246.72:/home/landlord/dist/
ssh -i ~/.ssh/viettel root@139.59.246.72 \
  'cd /home/landlord && git pull && npm ci --omit=dev && systemctl restart landlord'
```

Logs: `journalctl -u landlord -f`. To back up, copy each database with `VACUUM INTO`, not `cp`, while the app runs.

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

`data/seed*.json` contains real personal data of landlords and tenants (names, emails, phone numbers, addresses). The agent account can see and change everyone's data, so give it a strong password. Keep the repository and any deployment private.
