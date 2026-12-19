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

## MOT dates from DVLA

With a DVLA Vehicle Enquiry Service key set, a garage can add a customer with only the
registration: the MOT date is fetched from DVLA. Each night, before reminders are worked out,
the check asks DVLA about two kinds of car and takes DVLA's date where it differs:

- a car about to be reminded, so nobody is reminded about an MOT that is already done;
- a car whose MOT ran out in the last 60 days, at most once a week, to pick up its new date.

At most 40 cars are asked about per night (15 when the check is run by hand), with a pause
between them, to stay inside DVLA's limit of 2 requests a second and the Worker's own limits.

Settings on the Worker:

- `DVLA_TEST_KEY` (secret): key for DVLA's test service. It only knows DVLA's test registrations.
- `DVLA_API_KEY` (secret): key for the live service.
- `DVLA_MODE` (plain text): `test` (the default) or `live`.

The keys are entered in the Cloudflare dashboard and are never in this repository. Uploads
inherit the existing secrets (`bindings_inherit=strict`) rather than sending them again.
The owner can check a single registration with `POST /api/lookup {"reg": "AA19MOT"}`.

## Garages and signing in

Each garage has its own private address, `/g/<code>`, and its own passcode. A garage sees and
changes only its own customers. The owner adds garages on the Garages tab of `/owner`; the link
and passcode are shown once, and only a salted hash of the passcode is stored. "New passcode"
replaces it and ends that garage's existing sign-ins. Five wrong passcodes lock a sign-in for
15 minutes (the owner sign-in too). The first garage is the demo (`/g/demo`), which signs in
with the `DEMO_PASSCODE` secret and is the only one that can be reset. `/` goes to `/g/demo`.

What is left to do is in `docs/todo.md`.
