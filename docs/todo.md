# MOT Reminders: what is left to do

Kept up to date as things are agreed. Last updated 19 December 2026.

## Done

- Demo with plain garage page and separate owner's view.
- MOT dates from DVLA (live key): add a customer by registration only; nightly re-check.
- Call list for customers with no mobile or email.
- A private link and passcode for each garage, with a lock after five wrong passcodes.

## Agreed, to build (in this order)

1. **Send texts for real** through The SMS Works. The token is set as the `SMSWORKS_TOKEN` secret.
   Send only to approved numbers at first. Needs an SMS Works Reply Number so "Reply STOP" works.
2. **Know when it breaks, and repair itself** (agreed 19 Dec):
   - the nightly check records whether it finished; a second run later that morning redoes it if not;
     failed texts are retried the next night;
   - a watchdog messages Stephen if it is still failing after the retry;
   - a scheduled agent reads the health report each morning, can re-run the check or retry sends,
     and writes up anything needing a code change, a key or money for Stephen to approve.
     No unattended code changes to the live system.
   - database backups.
3. **Trial rules**: first month free, capped at 200 texts; card details taken at sign-up;
   unpaid pilots limited to the first three to five garages.
4. **Taking payment**: £15 a month, no contract.
5. **Loading a garage's customer list**:
   - several customers at once by registration only, with DVLA dates fetched in the background;
   - an agent that reads scanned or photographed pages (diary, printout) into the list: it reads
     name, phone and registration, DVLA catches misread plates, and anything it is unsure of goes
     on a "please check" list. Needs an AI key, and must be covered in the privacy notice.
6. **Send emails** through Zoho ZeptoMail (replies asking to stop must be read and acted on first): customer email reminders and the garage's weekly
   summary. Needs a ZeptoMail account, its key as a secret, and DNS records on purepc.co.uk.

## With Stephen

- Legal pack drafted 19 Dec (compliance check, privacy notice, terms, data agreement, wording for
  garages): https://claude.ai/artifact/7WcCqcwivCZh14cK2ac4sB . For a solicitor to check; the main
  question is whether garages can rely on the existing-customer rule for reminders.

- ICO registration (cancelled September 2025; needed before any real customer data).
- Have the privacy notice, terms and data agreement checked once drafted.
- First garages: individual messages on Facebook; a pilot garage.

## Later (parked 18 Dec)

- Weekly email says how many reminded customers have since renewed, with their names.
- Show the make and colour when a registration is typed, to catch mistyped plates.
- Flag a car that may have been sold (newer logbook date) or exported.
- Service reminders alongside MOT reminders (needs a date from the garage).
- First MOT date for cars under three years old; tax reminders; targeted offers.

## Limits to watch

- DVLA: 5,000 lookups a month and 2 a second. Needs raising after a handful of garages.
- Cloudflare free plan limits on outside calls per run.
- The "Reset demo data" button puts made-up plates back into the demo garage.
