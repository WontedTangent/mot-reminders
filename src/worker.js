// MOT Reminders: the Cloudflare Worker.
// fetch() serves the garage's page and its JSON API; scheduled() is the nightly check.
// Dry run only: nothing in this file sends a text.
import * as E from './engine.js';
import * as D from './db.js';
import { PAGE } from './page.js';

const MAX_CUSTOMERS = 2000;
const MAX_BODY_BYTES = 200_000;
const COOKIE = 'mot_demo';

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

export async function runCheck(db, garage, todayIso) {
  const reminderDays = reminderDaysOf(garage);
  const customers = await D.listCustomers(db, garage.id);
  const sent = await D.sentStages(db, garage.id);
  const sentByCustomer = new Map();
  for (const m of sent) {
    if (!sentByCustomer.has(m.customer_id)) sentByCustomer.set(m.customer_id, []);
    sentByCustomer.get(m.customer_id).push(m);
  }

  const statements = [];
  for (const customer of customers) {
    const pick = E.pickReminder(customer, todayIso, reminderDays, sentByCustomer.get(customer.id) || []);
    if (!pick) continue;
    const body = E.renderMessage(garage.template, customer, garage, pick.days);
    statements.push(
      D.insertMessageStatement(db, garage.id, {
        customer_id: customer.id,
        stage: pick.stage,
        mot_due: customer.mot_due,
        to_name: customer.name,
        to_mobile: customer.mobile,
        reg: customer.reg,
        body,
        parts: E.smsParts(body),
        run_date: todayIso
      })
    );
  }
  if (statements.length === 0) return 0;
  const results = await db.batch(statements);
  return results.reduce((n, r) => n + ((r.meta && r.meta.changes) || 0), 0);
}

// ---------- signing in ----------

async function tokenFor(passcode) {
  const bytes = new TextEncoder().encode(`mot-demo:${passcode}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signedIn(request, env) {
  if (!env.DEMO_PASSCODE) return true; // no passcode set (local use)
  const cookies = request.headers.get('cookie') || '';
  const match = cookies.split(';').map(c => c.trim()).find(c => c.startsWith(`${COOKIE}=`));
  if (!match) return false;
  return sameText(match.slice(COOKIE.length + 1), await tokenFor(env.DEMO_PASSCODE));
}

// ---------- what the page shows ----------

async function stateFor(db, garage, todayIso) {
  const reminderDays = reminderDaysOf(garage);
  const customers = (await D.listCustomers(db, garage.id)).map(c => {
    const days = E.daysUntil(c.mot_due, todayIso);
    return {
      id: c.id,
      name: c.name,
      mobile: c.mobile,
      mobileShown: E.formatMobile(c.mobile),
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
    stage: m.stage,
    to_name: m.to_name,
    toShown: E.formatMobile(m.to_mobile),
    regShown: E.formatReg(m.reg),
    body: m.body,
    parts: m.parts,
    status: m.status,
    run_date: m.run_date,
    runShown: E.friendlyDate(m.run_date)
  }));
  const example = { name: 'Priya Shah', reg: 'MT21KXA', mot_due: E.addDays(todayIso, Math.max(...reminderDays)) };
  return {
    today: todayIso,
    todayShown: E.friendlyDate(todayIso),
    realToday: E.todayInLondon(),
    garage: { name: garage.name, phone: garage.phone, reminderDays, template: garage.template },
    preview: E.renderMessage(garage.template, example, garage, Math.max(...reminderDays)),
    customers,
    messages,
    counts: {
      customers: customers.length,
      dueNow: customers.filter(c => c.status === 'due-now').length,
      dueSoon: customers.filter(c => c.status === 'due-soon').length,
      overdue: customers.filter(c => c.status === 'overdue').length,
      texts: await D.countMessages(db, garage.id)
    }
  };
}

function checkCustomer(body) {
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!name) return { error: 'Please enter a name.' };
  const mobile = E.normaliseMobile(body.mobile);
  if (!mobile) return { error: 'That mobile number is not a UK mobile (07…).' };
  const reg = E.normaliseReg(body.reg);
  if (!reg) return { error: 'That registration does not look right.' };
  const motDue = E.parseDate(body.motDue);
  if (!motDue) return { error: 'The MOT due date is not a date. Use DD/MM/YYYY.' };
  return { customer: { name, mobile, reg, mot_due: motDue } };
}

function checkSettings(body) {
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
  if (!template || template.length > 300) return { error: 'The wording must be 1 to 300 characters.' };
  return { settings: { name, phone, reminderDays: [...days].sort((a, b) => b - a), template } };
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

  if (method === 'GET' && path === '/') {
    return new Response(PAGE, {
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
    const given = String(body.passcode ?? '');
    if (!sameText(await tokenFor(given), await tokenFor(env.DEMO_PASSCODE))) return fail(401, 'That passcode is not right.');
    const cookie = `${COOKIE}=${await tokenFor(env.DEMO_PASSCODE)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  }

  if (!(await signedIn(request, env))) return fail(401, 'Please enter the passcode.');

  const db = env.DB;
  const garage = await getGarage(db);

  if (method === 'GET' && path === '/api/state') {
    const when = pretendDate(url.searchParams.get('today'));
    if (when.error) return fail(400, when.error);
    return json(await stateFor(db, garage, when.today));
  }

  if (method === 'POST' && path === '/api/run') {
    const when = pretendDate(body.today);
    if (when.error) return fail(400, when.error);
    return json({ created: await runCheck(db, garage, when.today), today: when.today });
  }

  if (method === 'POST' && path === '/api/customers') {
    const checked = checkCustomer(body);
    if (checked.error) return fail(400, checked.error);
    if ((await D.countCustomers(db, garage.id)) >= MAX_CUSTOMERS) return fail(400, 'The demo holds up to 2,000 customers.');
    await D.upsertCustomerStatement(db, garage.id, checked.customer).run();
    return json({ ok: true });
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

  if (method === 'POST' && path === '/api/settings') {
    const checked = checkSettings(body);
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
    for (const garage of await D.allGarages(env.DB)) {
      await runCheck(env.DB, garage, today);
    }
  }
};
