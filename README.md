# MOT Reminders (demo)

Texts a garage's customers before their MOT is due. This is the demonstration build: **dry run only, nothing is sent**, and the customers are invented.

- Design: `docs/design.md`. Plan: `docs/plan.md`.
- The rules (dates, who gets which reminder, wording): `src/engine.js`
- The service (Cloudflare Worker + D1 database + nightly check): `src/worker.js`, `src/db.js`
- The garage's page: `src/page.js`

## Try it on this computer

Needs Node 22 or newer. Nothing to install.

    npm test      # runs the checks
    npm start     # opens the demo at http://localhost:8787

To try it on Cloudflare's own local runtime instead: `npm install`, then `npx wrangler dev --local`.

## Put it on Cloudflare

    npx wrangler d1 create mot-reminders-demo     # paste the id it prints into wrangler.toml
    npx wrangler secret put DEMO_PASSCODE         # the passcode people type to open the demo
    npx wrangler deploy

The tables and the demo garage are created the first time the page is opened. The nightly check runs at 06:00 UTC.

## Not built yet

- Sending real texts (an SMS provider).
- Looking up the MOT due date from the registration (DVLA Vehicle Enquiry Service, once the key arrives).
- More than one garage signing in. Every record already belongs to a garage.
- Before real customer data goes in: ICO registration, a privacy notice, and each garage's agreement to how its customers' details are used.

## Where the live demo is

- Address: https://mot.purepc.co.uk (passcode needed; set as the `DEMO_PASSCODE` secret on the Worker)
- Cloudflare Worker: `mot-reminders-demo`. Database (D1): `mot-reminders-demo`. Nightly check: 06:00 UTC.
- Deployed 17 December 2026 from `dist/worker.min.js` (built by `node scripts/build-deploy.mjs`).
