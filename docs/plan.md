# MOT Reminders demo: build plan

**Goal:** a working, dry-run MOT reminder service for one demo garage, runnable locally and deployable to Cloudflare.

**Architecture:** the reminder rules are pure functions in `src/engine.js`. `src/db.js` holds the SQL. `src/worker.js` is the Cloudflare Worker (`fetch` for the page and JSON API, `scheduled` for the nightly check). `src/page.js` is the single HTML page. Tests run in Node 22 against the same modules, with `tests/helpers/d1.js` standing in for Cloudflare's D1 using Node's built-in SQLite.

**Spec:** `docs/design.md`

## Global constraints

- Dry run only: no code path sends a text. Every message row has status `dry_run`.
- No external services. No real personal data in the repo: sample people are invented, mobiles are in 07700 900000–900999, the garage landline is in 01632 960000–960999.
- Dates are ISO `YYYY-MM-DD` strings; "today" is the date in Europe/London.
- The page builds everything with `textContent` (no `innerHTML` with data).
- Reminder days default `[30, 7]`. Text ends with "Reply STOP to opt out".

## Review focus

1. Customer added after the 30-day point: gets exactly one text (the 7-day one), not two.
2. The check run twice on the same day: no duplicate texts.
3. Due date moved on a year after the MOT is done: reminders start again for the new date.
4. Bad pasted rows (wrong date, landline number, missing reg): reported by line number, good rows still imported.
5. Opted-out or overdue customers: no text.

## Tasks

1. **Engine** (`src/engine.js`, `tests/engine.test.js`): `normaliseReg`, `normaliseMobile`, `parseDate` (DD/MM/YYYY or ISO), `todayInLondon`, `daysUntil`, `statusFor`, `renderMessage`, `smsParts`, `pickReminder`, `parseCustomerList`, `sampleCustomers(today)`.
2. **Service** (`schema.sql`, `src/db.js`, `src/worker.js`, `tests/helpers/d1.js`, `tests/worker.test.js`): routes `GET /`, `POST /api/login`, `GET /api/state`, `POST /api/customers`, `POST /api/customers/import`, `POST /api/customers/:id` (update due date / opt-out), `DELETE /api/customers/:id`, `POST /api/run`, `POST /api/settings`, `POST /api/reset`; `scheduled()` runs the check for every garage. Passcode via `DEMO_PASSCODE`.
3. **Page** (`src/page.js`): summary, "pretend today is" + run button, customers, texts, settings, dry-run banner.
4. **End to end** (`tests/helpers/serve.js`): run locally, check in a real browser at phone and desktop widths, `wrangler.toml` and README for deployment.
