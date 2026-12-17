# MOT Reminders demo: short design

Date: 17 December 2026. Owner: Stephen O'Connor (PurePC / Pure Pixel Creations Ltd). Approved in chat ("Yes, start the demo").

## Why

Stephen wants something working to show an independent garage: "this is what your customers would get, and this is what you'd see." No garage has replied to the first emails yet, so the demo is also the thing to talk through on the phone or in person. DVSA's MOT history API is closed to new sign-ups, and the DVLA key has only just been applied for, so the demo must not depend on either.

## What it does

- A garage has a list of customers: name, mobile, registration, MOT due date. Customers are added one at a time or pasted in as a list (CSV).
- A nightly check finds customers whose MOT is due within 30 days or within 7 days and queues a text in the garage's name, with the garage's phone number and "Reply STOP to opt out".
- **Dry run:** nothing is sent. The page shows exactly what would have gone out, to whom and when.
- The garage's page shows: who is due soon, who is overdue, every text queued, and the garage's settings (name, phone, reminder days, wording).
- For demonstrating: a "pretend today is" date and a "run tonight's check" button, so a whole year can be walked through in a minute, and a "reset demo data" button.
- A customer can be marked as opted out (the demo's stand-in for replying STOP); opted-out customers get nothing.

## Rules

- One reminder per stage per MOT: a customer never gets the same 30-day or 7-day text twice for the same due date.
- If a customer is added late (say 5 days before), they get the 7-day text only, not both.
- Nothing is sent after the due date has passed.
- UK mobiles only (07… or +447…), stored as +447….
- Dates are worked out for the UK (Europe/London).

## Not in the demo

- Real text sending (an SMS provider comes later).
- The DVLA lookup (added when the key arrives; it will catch cars tested elsewhere and fill in due dates from the registration).
- Customer replies, billing, more than one garage signing in. The data model already has a garage on every record so more garages can be added.
- Real customer data. The demo uses invented people and Ofcom's reserved "TV drama" phone numbers. PurePC must be registered with the ICO before real data goes in.

## Approaches considered

| Choice | Options | Picked |
|---|---|---|
| Where the due date comes from | DVSA API (closed), DVLA lookup (key pending), **garage supplies it** | Garage supplies it: works today, and garages already hold it. |
| Where it runs | **Cloudflare Worker + D1 database + nightly cron**, a small VPS app, a spreadsheet + script | Cloudflare: nothing to keep patched, free at this size, already Stephen's account. |
| How it is tested | Cloudflare's own test runner, **plain Node tests against the same code with a small database stand-in** | Plain Node: no heavy tooling; the reminder rules are pure functions. |
| Who can open the demo | Public, **one shared passcode** | Passcode, so a stranger cannot fill it with data. |

## Builder's discretion

File layout, the page's look (plain, sturdy, readable on a phone in a workshop), wording of the sample texts.
