// MOT Reminders: the Cloudflare Worker.
// fetch() serves the garage's page and its JSON API; scheduled() is the nightly check.
// Dry run only: nothing in this file sends a text. The only outside service it calls is DVLA.
import * as E from './engine.js';
import * as D from './db.js';
import { GARAGE_PAGE, OWNER_PAGE } from './page.js';
import { dvlaConfig, lookupVehicle } from './dvla.js';

const MAX_CUSTOMERS = 2000;
const MAX_BODY_BYTES = 200_000;
const COOKIE = 'mot_demo';
const OWNER_COOKIE = 'mot_owner';
// Only the owner may run the check by hand, reset the demo, change wording or pretend the date.
const OWNER_ONLY = new Set(['/api/run', '/api/reset', '/api/settings', '/api/summary', '/api/lookup']);
// DVLA lookups in one night across all garages, and in one check run by hand. A Worker may make
// only so many outside calls in one go, and DVLA allows 2 a second, hence the pause between them.
const DVLA_NIGHTLY_LOOKUPS = 40;
const DVLA_MANUAL_LOOKUPS = 15;
const DVLA_GAP_MS = 550;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });
const fail = (status, error) => json({ error }, status);

let ready = new WeakSet();

// Create the tables and the demo garage the first time this database is used.
async function getGarage(db) {
  if (!ready.has(db)) {
    await D.ensureSchema(db);
    ready.add(db);
  }
  return (await D.firstGarage(db)) || D.seedDemo(db, E.todayInLondon());
}

function reminderDaysOf(garage) {
  try {
    const days = JSON.parse(garage.reminder_days);
    if (Array.isArray(days) && days.length) return days;
  } catch (e) { /* fall through */ }
  return E.DEFAULT_REMINDER_DAYS;
}

// ---------- the nightly check ----------

async function sentByCustomerFor(db, garageId) {
  const sentByCustomer = new Map();
  for (const m of await D.sentStages(db, garageId)) {
    if (!sentByCustomer.has(m.customer_id)) sentByCustomer.set(m.customer_id, []);
    sentByCustomer.get(m.customer_id).push(m);
  }
  return sentByCustomer;
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const gapOf = env => (env.DVLA_GAP_MS === undefined ? DVLA_GAP_MS : Number(env.DVLA_GAP_MS) || 0);

// Before the reminders are worked out, ask DVLA about the cars that matter tonight and take its
// MOT date where it differs. `budget` ({ left, used }) is shared across garages in one run.
export async function refreshDates(db, garage, todayIso, config, budget, gapMs) {
  const out = { datesChecked: 0, datesUpdated: 0 };
  if (!config || budget.left <= 0) return out;
  const reminderDays = reminderDaysOf(garage);
  const sentByCustomer = await sentByCustomerFor(db, garage.id);
  const aboutToRemind = [];
  const runOut = [];
  for (const customer of await D.listCustomers(db, garage.id)) {
    const reminding = E.pickReminders(customer, todayIso, reminderDays, sentByCustomer.get(customer.id) || [], garage.both_rule).length > 0;
    if (E.dueForDvlaCheck(customer, todayIso, reminding)) (reminding ? aboutToRemind : runOut).push(customer);
  }
  const statements = [];
  for (const customer of [...aboutToRemind, ...runOut]) {
    if (budget.left <= 0) break;
    if (budget.used > 0 && gapMs > 0) await pause(gapMs);
    budget.left -= 1;
    budget.used += 1;
    const answer = await lookupVehicle(customer.reg, config);
    // Told to slow down, or DVLA is not answering: stop asking for tonight. Dates stay as they are.
    if (answer.outcome === 'busy' || (answer.outcome === 'unavailable' && answer.status !== 400)) {
      budget.left = 0;
      break;
    }
    out.datesChecked += 1;
    const changed = answer.outcome === 'found' && answer.motDue && answer.motDue !== customer.mot_due;
    if (changed) out.datesUpdated += 1;
    statements.push(D.dvlaCheckedStatement(db, garage.id, customer.id, todayIso, changed ? answer.motDue : null));
  }
  if (statements.length) await db.batch(statements);
  return out;
}

export async function runCheck(db, garage, todayIso) {
  const reminderDays = reminderDaysOf(garage);
  const customers = await D.listCustomers(db, garage.id);
  const sentByCustomer = await sentByCustomerFor(db, garage.id);

  const statements = [];
  const channels = [];
  for (const customer of customers) {
    const picks = E.pickReminders(customer, todayIso, reminderDays, sentByCustomer.get(customer.id) || [], garage.both_rule);
    for (const pick of picks) {
      const row = {
        customer_id: customer.id,
        channel: pick.channel,
        stage: pick.stage,
        mot_due: customer.mot_due,
        to_name: customer.name,
        reg: customer.reg,
        subject: null,
        body: '',
        parts: 0,
        status: 'dry_run',
        run_date: todayIso
      };
      if (pick.channel === 'sms') {
        row.to_address = customer.mobile;
        row.body = E.renderMessage(garage.template, customer, garage, pick.days);
        row.parts = E.smsParts(row.body);
      } else if (pick.channel === 'email') {
        const email = E.renderEmail(garage.email_template, customer, garage, pick.days);
        row.to_address = customer.email;
        row.subject = email.subject;
        row.body = email.body;
      } else {
        // No mobile or email: the garage rings them. This is a job for a person, not a message.
        row.to_address = customer.landline || '';
        row.status = 'to_call';
      }
      statements.push(D.insertMessageStatement(db, garage.id, row));
      channels.push(pick.channel);
    }
  }
  const out = { created: 0, calls: 0 };
  if (statements.length === 0) return out;
  const results = await db.batch(statements);
  results.forEach((result, i) => {
    const added = (result.meta && result.meta.changes) || 0;
    if (channels[i] === 'call') out.calls += added;
    else out.created += added;
  });
  return out;
}

// ---------- signing in ----------

async function tokenFor(kind, passcode) {
  const bytes = new TextEncoder().encode(`mot-${kind}:${passcode}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cookieValue(request, name) {
  const cookies = request.headers.get('cookie') || '';
  const match = cookies.split(';').map(c => c.trim()).find(c => c.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : '';
}

// Who is asking: the owner (PurePC), a garage, or nobody.
async function whoIs(request, env) {
  let owner;
  if (env.OWNER_PASSCODE) {
    owner = sameText(cookieValue(request, OWNER_COOKIE), await tokenFor('owner', env.OWNER_PASSCODE));
  } else {
    owner = !env.DEMO_PASSCODE; // nothing set at all: local use, everything open
  }
  let garage = owner;
  if (!garage) {
    garage = env.DEMO_PASSCODE
      ? sameText(cookieValue(request, COOKIE), await tokenFor('demo', env.DEMO_PASSCODE))
      : false;
  }
  return { owner, garage };
}

async function login(body, expected, kind, cookieName) {
  if (!expected) return fail(401, 'That passcode is not right.');
  const given = String(body.passcode ?? '');
  if (!sameText(await tokenFor(kind, given), await tokenFor(kind, expected))) return fail(401, 'That passcode is not right.');
  const cookie = `${cookieName}=${await tokenFor(kind, expected)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

// ---------- what the page shows ----------

function contactSummary(c) {
  const parts = [];
  if (c.mobile) parts.push(E.formatMobile(c.mobile));
  if (c.landline) parts.push(`${E.formatLandline(c.landline)} (landline)`);
  if (c.email) parts.push(c.email);
  return parts.length ? parts.join(' · ') : 'No phone or email';
}

// What has been done for this customer about their current MOT, in a form the page can put into words.
function lastActionFor(customer, activity) {
  const rows = activity.filter(m => m.customer_id === customer.id && m.mot_due === customer.mot_due);
  if (rows.length === 0) return { kind: 'none' };
  const latest = rows.reduce((a, b) => (b.run_date >= a.run_date ? b : a)).run_date;
  const recent = rows.filter(m => m.run_date === latest);
  const call = recent.find(m => m.channel === 'call');
  if (call) return { kind: call.status === 'called' ? 'called' : 'call', callId: call.id, dateShown: E.friendlyDate(latest) };
  const channels = ['sms', 'email'].filter(ch => recent.some(m => m.channel === ch));
  return { kind: 'sent', channels, dateShown: E.friendlyDate(latest) };
}

async function stateFor(db, garage, todayIso, canLookUp = false) {
  const reminderDays = reminderDaysOf(garage);
  const activity = await D.allActivity(db, garage.id);
  const customers = (await D.listCustomers(db, garage.id)).map(c => {
    const days = E.daysUntil(c.mot_due, todayIso);
    const reach = E.channelsFor({ ...c, opted_out: 0 }, 'both');
    return {
      lastAction: lastActionFor(c, activity),
      inWindow: days >= 0 && days <= Math.max(...reminderDays),
      id: c.id,
      name: c.name,
      mobile: c.mobile,
      mobileShown: c.mobile ? E.formatMobile(c.mobile) : '',
      landline: c.landline,
      email: c.email,
      contact: contactSummary(c),
      reach: reach.length === 2 ? 'both' : reach[0],
      reg: c.reg,
      regShown: E.formatReg(c.reg),
      mot_due: c.mot_due,
      dueShown: E.friendlyDate(c.mot_due),
      days,
      status: E.statusFor(days, reminderDays),
      opted_out: Boolean(c.opted_out)
    };
  });
  // Coming up first (soonest at the top), then the overdue ones, most recent first.
  customers.sort((a, b) => {
    if ((a.days < 0) !== (b.days < 0)) return a.days < 0 ? 1 : -1;
    return a.days < 0 ? b.days - a.days : a.days - b.days;
  });
  const messages = (await D.listMessages(db, garage.id)).map(m => ({
    id: m.id,
    channel: m.channel,
    stage: m.stage,
    to_name: m.to_name,
    toShown: m.channel === 'sms' ? E.formatMobile(m.to_address) : m.to_address,
    regShown: E.formatReg(m.reg),
    subject: m.subject,
    body: m.body,
    parts: m.parts,
    status: m.status,
    run_date: m.run_date,
    runShown: E.friendlyDate(m.run_date)
  }));
  const calls = (await D.listCalls(db, garage.id)).map(m => ({
    id: m.id,
    stage: m.stage,
    to_name: m.to_name,
    phoneShown: E.formatLandline(m.to_address),
    regShown: E.formatReg(m.reg),
    mot_due: m.mot_due,
    dueShown: E.friendlyDate(m.mot_due),
    days: E.daysUntil(m.mot_due, todayIso),
    status: m.status,
    runShown: E.friendlyDate(m.run_date)
  }));
  const example = { name: 'Priya Shah', reg: 'MT21KXA', mot_due: E.addDays(todayIso, Math.max(...reminderDays)) };
  const exampleEmail = E.renderEmail(garage.email_template, example, garage, Math.max(...reminderDays));
  const tally = await D.counts(db, garage.id);
  return {
    today: todayIso,
    todayShown: E.friendlyDate(todayIso),
    realToday: E.todayInLondon(),
    testMode: true, // nothing is sent to customers yet
    garage: {
      name: garage.name,
      phone: garage.phone,
      contactEmail: garage.contact_email || null,
      reminderDays,
      template: garage.template,
      emailTemplate: garage.email_template,
      bothRule: garage.both_rule
    },
    canLookUp,
    preview: {
      sms: E.renderMessage(garage.template, example, garage, Math.max(...reminderDays)),
      emailSubject: exampleEmail.subject,
      emailBody: exampleEmail.body
    },
    customers,
    messages,
    calls,
    counts: {
      customers: customers.length,
      dueNow: customers.filter(c => c.status === 'due-now').length,
      dueSoon: customers.filter(c => c.status === 'due-soon').length,
      overdue: customers.filter(c => c.status === 'overdue').length,
      messages: tally.messages,
      toCall: tally.toCall
    }
  };
}

// With `dateOptional`, an empty date is allowed and comes back as mot_due null, to be looked up.
function checkCustomer(body, dateOptional = false) {
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!name) return { error: 'Please enter a name.' };
  const phoneRaw = String(body.phone ?? '').trim();
  const phone = phoneRaw ? E.normalisePhone(phoneRaw) : { mobile: null, landline: null };
  if (!phone) return { error: 'That phone number is not a UK number.' };
  const emailRaw = String(body.email ?? '').trim();
  const email = emailRaw ? E.normaliseEmail(emailRaw) : null;
  if (emailRaw && !email) return { error: 'That email address does not look right.' };
  const reg = E.normaliseReg(body.reg);
  if (!reg) return { error: 'That registration does not look right.' };
  const dateRaw = String(body.motDue ?? '').trim();
  if (!dateRaw && !dateOptional) return { error: 'Please enter the date the MOT runs out.' };
  const motDue = dateRaw ? E.parseDate(dateRaw) : null;
  if (dateRaw && !motDue) return { error: 'The MOT due date is not a date. Use DD/MM/YYYY.' };
  return { customer: { name, mobile: phone.mobile, landline: phone.landline, email, reg, mot_due: motDue } };
}

function checkSettings(body, garage) {
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 60) return { error: 'The garage name must be 1 to 60 characters.' };
  const phone = String(body.phone ?? '').trim();
  if (!/^[0-9 +()-]{5,20}$/.test(phone)) return { error: 'The phone number should be digits and spaces.' };
  const days = body.reminderDays;
  const validDays =
    Array.isArray(days) && days.length >= 1 && days.length <= 3 &&
    days.every(d => Number.isInteger(d) && d >= 1 && d <= 90) && new Set(days).size === days.length;
  if (!validDays) return { error: 'Reminder days must be one to three whole numbers between 1 and 90.' };
  const template = String(body.template ?? '').trim();
  if (!template || template.length > 300) return { error: 'The text wording must be 1 to 300 characters.' };
  const emailTemplate = body.emailTemplate === undefined ? garage.email_template : String(body.emailTemplate).trim();
  if (!emailTemplate || emailTemplate.length > 1000) return { error: 'The email wording must be 1 to 1,000 characters.' };
  const bothRule = body.bothRule === undefined ? garage.both_rule : body.bothRule;
  if (!['both', 'sms', 'email'].includes(bothRule)) return { error: 'Choose text and email, text only, or email only.' };
  return { settings: { name, phone, reminderDays: [...days].sort((a, b) => b - a), template, emailTemplate, bothRule } };
}

function checkDetails(body) {
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 60) return { error: 'Please enter the garage name (up to 60 characters).' };
  const phone = String(body.phone ?? '').trim();
  if (!/^[0-9 +()-]{5,20}$/.test(phone)) return { error: 'The phone number should be digits and spaces.' };
  const emailRaw = String(body.contactEmail ?? '').trim();
  const contactEmail = emailRaw ? E.normaliseEmail(emailRaw) : null;
  if (emailRaw && !contactEmail) return { error: 'That email address does not look right.' };
  return { details: { name, phone, contactEmail } };
}

function pretendDate(value) {
  if (value === undefined || value === null || value === '') return { today: E.todayInLondon() };
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? E.parseDate(value) : null;
  return iso ? { today: iso } : { error: 'That date is not valid. Use YYYY-MM-DD.' };
}

// ---------- routing ----------

async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.toLowerCase().startsWith('application/json')) return { status: 415, error: 'Send JSON.' };
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return { status: 413, error: 'That is too much in one go.' };
  try {
    const body = text ? JSON.parse(text) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, error: 'Send a JSON object.' };
    return { body };
  } catch (e) {
    return { status: 400, error: 'That is not valid JSON.' };
  }
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === 'GET' && (path === '/' || path === '/owner')) {
    return new Response(path === '/' ? GARAGE_PAGE : OWNER_PAGE, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-robots-tag': 'noindex'
      }
    });
  }
  if (!path.startsWith('/api/')) return fail(404, 'Not found.');

  let body = {};
  if (method === 'POST') {
    const parsed = await readJson(request);
    if (parsed.error) return fail(parsed.status, parsed.error);
    body = parsed.body;
  }

  if (method === 'POST' && path === '/api/login') {
    if (!env.DEMO_PASSCODE) return json({ ok: true });
    return login(body, env.DEMO_PASSCODE, 'demo', COOKIE);
  }
  if (method === 'POST' && path === '/api/owner/login') {
    if (!env.OWNER_PASSCODE && !env.DEMO_PASSCODE) return json({ ok: true });
    return login(body, env.OWNER_PASSCODE, 'owner', OWNER_COOKIE);
  }

  const who = await whoIs(request, env);
  if (!who.garage) return fail(401, 'Please enter the passcode.');
  const pretending = path === '/api/state' && url.searchParams.get('today');
  if (!who.owner && (OWNER_ONLY.has(path) || pretending)) return fail(403, 'That is only available in the owner view.');

  const db = env.DB;
  const garage = await getGarage(db);

  if (method === 'GET' && path === '/api/state') {
    const when = pretendDate(url.searchParams.get('today'));
    if (when.error) return fail(400, when.error);
    return json(await stateFor(db, garage, when.today, Boolean(dvlaConfig(env))));
  }

  if (method === 'GET' && path === '/api/summary') {
    const when = pretendDate(url.searchParams.get('today'));
    if (when.error) return fail(400, when.error);
    const activity = await D.allActivity(db, garage.id);
    const summary = E.weeklySummary(
      garage,
      {
        messages: activity.filter(m => m.channel !== 'call'),
        calls: activity.filter(m => m.channel === 'call'),
        customers: await D.listCustomers(db, garage.id)
      },
      when.today,
      { testMode: true, link: url.origin }
    );
    return json({ to: garage.contact_email || null, ...summary, today: when.today });
  }

  if (method === 'POST' && path === '/api/details') {
    const checked = checkDetails(body);
    if (checked.error) return fail(400, checked.error);
    await D.saveDetails(db, garage.id, checked.details);
    return json({ ok: true });
  }

  if (method === 'POST' && path === '/api/run') {
    const when = pretendDate(body.today);
    if (when.error) return fail(400, when.error);
    // DVLA knows only the real date, so it is asked only when the check is for today.
    const forToday = body.today === undefined || body.today === null || body.today === '';
    const dates = forToday
      ? await refreshDates(db, garage, when.today, dvlaConfig(env), { left: DVLA_MANUAL_LOOKUPS, used: 0 }, gapOf(env))
      : { datesChecked: 0, datesUpdated: 0 };
    return json({ ...(await runCheck(db, garage, when.today)), ...dates, today: when.today });
  }

  if (method === 'POST' && path === '/api/lookup') {
    const config = dvlaConfig(env);
    if (!config) return fail(400, 'No DVLA key is set for this mode.');
    const reg = E.normaliseReg(body.reg);
    if (!reg) return fail(400, 'That registration does not look right.');
    const answer = await lookupVehicle(reg, config);
    return json({ mode: config.mode, ...answer });
  }

  if (method === 'POST' && path === '/api/customers') {
    const config = dvlaConfig(env);
    const checked = checkCustomer(body, Boolean(config));
    if (checked.error) return fail(400, checked.error);
    if ((await D.countCustomers(db, garage.id)) >= MAX_CUSTOMERS) return fail(400, 'The demo holds up to 2,000 customers.');
    const customer = checked.customer;
    if (customer.mot_due) {
      await D.upsertCustomerStatement(db, garage.id, customer).run();
      return json({ ok: true });
    }
    // No date typed: ask DVLA for it.
    const answer = await lookupVehicle(customer.reg, config);
    if (answer.outcome === 'not_found') {
      return fail(400, 'DVLA does not know that registration. Please check it, or type the date the MOT runs out.');
    }
    if (answer.outcome !== 'found') {
      return fail(400, 'We could not check with DVLA just now. Please type the date the MOT runs out, or try again in a minute.');
    }
    if (!answer.motDue) {
      return fail(400, 'DVLA has no MOT date for that registration. Please type the date the MOT runs out.');
    }
    const today = E.todayInLondon();
    await D.upsertCustomerStatement(db, garage.id, { ...customer, mot_due: answer.motDue, dvla_checked: today }).run();
    return json({ ok: true, lookedUp: true, motDue: answer.motDue, dueShown: E.fullDate(answer.motDue) });
  }

  if (method === 'POST' && path === '/api/customers/import') {
    const { rows, errors } = E.parseCustomerList(String(body.text ?? ''));
    const room = MAX_CUSTOMERS - (await D.countCustomers(db, garage.id));
    const accepted = rows.slice(0, Math.max(room, 0));
    if (accepted.length) await db.batch(accepted.map(c => D.upsertCustomerStatement(db, garage.id, c)));
    if (accepted.length < rows.length) errors.push({ line: 0, problem: 'the demo holds up to 2,000 customers; the rest were left out' });
    return json({ imported: accepted.length, errors });
  }

  const one = /^\/api\/customers\/(\d+)$/.exec(path);
  if (one && (method === 'POST' || method === 'DELETE')) {
    const id = Number(one[1]);
    if (!(await D.getCustomer(db, garage.id, id))) return fail(404, 'That customer is not on the list.');
    if (method === 'DELETE') {
      await D.deleteCustomer(db, garage.id, id);
      return json({ ok: true });
    }
    const fields = {};
    if (typeof body.optedOut === 'boolean') fields.opted_out = body.optedOut;
    if (body.motDue !== undefined) {
      const motDue = E.parseDate(body.motDue);
      if (!motDue) return fail(400, 'The MOT due date is not a date. Use DD/MM/YYYY.');
      fields.mot_due = motDue;
    }
    await D.updateCustomer(db, garage.id, id, fields);
    return json({ ok: true });
  }

  const oneCall = /^\/api\/calls\/(\d+)$/.exec(path);
  if (oneCall && method === 'POST') {
    const id = Number(oneCall[1]);
    if (!(await D.getCall(db, garage.id, id))) return fail(404, 'That is not on the call list.');
    if (typeof body.done !== 'boolean') return fail(400, 'Say whether the call is done.');
    await D.setCallStatus(db, garage.id, id, body.done ? 'called' : 'to_call');
    return json({ ok: true });
  }

  if (method === 'POST' && path === '/api/settings') {
    const checked = checkSettings(body, garage);
    if (checked.error) return fail(400, checked.error);
    await D.saveSettings(db, garage.id, checked.settings);
    return json({ ok: true });
  }

  if (method === 'POST' && path === '/api/reset') {
    await D.seedDemo(db, E.todayInLondon());
    return json({ ok: true });
  }

  return fail(404, 'Not found.');
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      console.error('Request failed:', error);
      return fail(500, 'Something went wrong. Please try again.');
    }
  },

  // The nightly check, for every garage.
  async scheduled(event, env) {
    await getGarage(env.DB);
    const today = E.todayInLondon();
    const config = dvlaConfig(env);
    const budget = { left: DVLA_NIGHTLY_LOOKUPS, used: 0 };
    for (const garage of await D.allGarages(env.DB)) {
      await refreshDates(env.DB, garage, today, config, budget, gapOf(env));
      await runCheck(env.DB, garage, today);
    }
  }
};
