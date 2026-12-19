import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeD1 } from './helpers/d1.js';
import { todayInLondon, addDays } from '../src/engine.js';

const TODAY = todayInLondon();
const PASSCODES = { DEMO_PASSCODE: 'demo-pass', OWNER_PASSCODE: 'owner-pass' };

function app(extraEnv = PASSCODES) {
  const env = { DB: makeD1(), ...extraEnv };
  async function call(method, path, body, headers = {}) {
    const init = { method, headers: { ...headers }, redirect: 'manual' };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['content-type'] = 'application/json';
    }
    const response = await worker.fetch(new Request('https://demo.test' + path, init), env, {});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: response.status, json, text, headers: response.headers };
  }
  const cookieOf = res => (res.headers.get('set-cookie') || '').split(';')[0];
  async function owner() {
    const res = await call('POST', '/api/owner/login', { passcode: 'owner-pass' });
    assert.equal(res.status, 200);
    return { cookie: cookieOf(res) };
  }
  // Sign a garage in at its own link; the page sends the link's code with every request.
  async function signIn(slug, passcode) {
    const res = await call('POST', '/api/login', { slug, passcode });
    return { res, headers: { cookie: cookieOf(res), 'x-garage': slug } };
  }
  async function newGarage(name = 'Bell Lane Garage') {
    const res = await call('POST', '/api/garages', { name, phone: '01632 960555' }, await owner());
    assert.equal(res.status, 200);
    return res.json;
  }
  return { env, call, owner, signIn, newGarage, cookieOf };
}

const CUSTOMER = { name: 'Ann Bell', phone: '07700 900999', reg: 'AB12 CDE', motDue: addDays(TODAY, 100) };

test('the owner adds a garage and is given its private link and a passcode', async () => {
  const { newGarage } = app();
  const made = await newGarage();
  assert.equal(made.name, 'Bell Lane Garage');
  assert.match(made.slug, /^[a-z0-9]{10,}$/);
  assert.equal(made.link, '/g/' + made.slug);
  assert.match(made.passcode, /^[a-z]+(-[a-z]+){3}-\d{6}$/);
});

test('two new garages get different links and passcodes', async () => {
  const { newGarage } = app();
  const a = await newGarage('A');
  const b = await newGarage('B');
  assert.notEqual(a.slug, b.slug);
  assert.notEqual(a.passcode, b.passcode);
});

test('a garage needs a name', async () => {
  const { call, owner } = app();
  const res = await call('POST', '/api/garages', { name: ' ', phone: '01632 960555' }, await owner());
  assert.equal(res.status, 400);
});

test('a new garage signs in with its own passcode and starts with no customers', async () => {
  const { call, signIn, newGarage } = app();
  const made = await newGarage();
  const { res, headers } = await signIn(made.slug, made.passcode);
  assert.equal(res.status, 200);
  const state = (await call('GET', '/api/state', undefined, headers)).json;
  assert.equal(state.garage.name, 'Bell Lane Garage');
  assert.equal(state.customers.length, 0);
});

test('each garage sees only its own customers, even with the same registration', async () => {
  const { call, signIn, newGarage } = app();
  const a = await newGarage('A');
  const b = await newGarage('B');
  const asA = (await signIn(a.slug, a.passcode)).headers;
  const asB = (await signIn(b.slug, b.passcode)).headers;
  assert.equal((await call('POST', '/api/customers', CUSTOMER, asA)).status, 200);
  assert.equal((await call('POST', '/api/customers', { ...CUSTOMER, name: 'Bob Carr' }, asB)).status, 200);
  const stateA = (await call('GET', '/api/state', undefined, asA)).json;
  const stateB = (await call('GET', '/api/state', undefined, asB)).json;
  assert.deepEqual(stateA.customers.map(c => c.name), ['Ann Bell']);
  assert.deepEqual(stateB.customers.map(c => c.name), ['Bob Carr']);
});

test('a garage cannot change or remove another garage\'s customer', async () => {
  const { call, signIn, newGarage } = app();
  const a = await newGarage('A');
  const b = await newGarage('B');
  const asA = (await signIn(a.slug, a.passcode)).headers;
  const asB = (await signIn(b.slug, b.passcode)).headers;
  await call('POST', '/api/customers', CUSTOMER, asA);
  const id = (await call('GET', '/api/state', undefined, asA)).json.customers[0].id;
  assert.equal((await call('DELETE', '/api/customers/' + id, undefined, asB)).status, 404);
  assert.equal((await call('GET', '/api/state', undefined, asA)).json.customers.length, 1);
});

test('one garage\'s sign-in does not open another garage\'s link', async () => {
  const { call, signIn, newGarage } = app();
  const a = await newGarage('A');
  const b = await newGarage('B');
  const asA = (await signIn(a.slug, a.passcode)).headers;
  const res = await call('GET', '/api/state', undefined, { cookie: asA.cookie, 'x-garage': b.slug });
  assert.equal(res.status, 401);
});

test('one garage\'s passcode does not work at another garage\'s link', async () => {
  const { signIn, newGarage } = app();
  const a = await newGarage('A');
  const b = await newGarage('B');
  assert.equal((await signIn(b.slug, a.passcode)).res.status, 401);
});

test('a wrong passcode and an unknown link are refused the same way', async () => {
  const { signIn, newGarage } = app();
  const made = await newGarage();
  const wrong = (await signIn(made.slug, 'nope')).res;
  const unknown = (await signIn('nosuchgarage', made.passcode)).res;
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.json.error, unknown.json.error);
});

test('five wrong passcodes lock that garage\'s sign-in, even for the right passcode', async () => {
  const { signIn, newGarage } = app();
  const made = await newGarage();
  for (let i = 0; i < 5; i++) assert.equal((await signIn(made.slug, 'wrong-' + i)).res.status, 401);
  const locked = (await signIn(made.slug, made.passcode)).res;
  assert.equal(locked.status, 429);
  assert.match(locked.json.error, /15 minutes/);
});

test('a lock on one garage does not lock another', async () => {
  const { signIn, newGarage } = app();
  const a = await newGarage('A');
  const b = await newGarage('B');
  for (let i = 0; i < 5; i++) await signIn(a.slug, 'wrong');
  assert.equal((await signIn(b.slug, b.passcode)).res.status, 200);
});

test('once the 15 minutes have passed the right passcode works again', async () => {
  const { env, signIn, newGarage } = app();
  const made = await newGarage();
  for (let i = 0; i < 5; i++) await signIn(made.slug, 'wrong');
  await env.DB.prepare('UPDATE garages SET locked_until = ? WHERE slug = ?').bind(new Date(Date.now() - 1000).toISOString(), made.slug).run();
  assert.equal((await signIn(made.slug, made.passcode)).res.status, 200);
});

test('signing in correctly clears the count of wrong tries', async () => {
  const { signIn, newGarage } = app();
  const made = await newGarage();
  for (let i = 0; i < 4; i++) await signIn(made.slug, 'wrong');
  assert.equal((await signIn(made.slug, made.passcode)).res.status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await signIn(made.slug, 'wrong')).res.status, 401);
  assert.equal((await signIn(made.slug, made.passcode)).res.status, 200);
});

test('five wrong owner passcodes lock the owner sign-in', async () => {
  const { call } = app();
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/owner/login', { passcode: 'wrong' })).status, 401);
  assert.equal((await call('POST', '/api/owner/login', { passcode: 'owner-pass' })).status, 429);
});

test('the passcode is not kept in readable form, and the garage list never shows it', async () => {
  const { env, call, owner, newGarage } = app();
  const made = await newGarage();
  const row = await env.DB.prepare('SELECT * FROM garages WHERE slug = ?').bind(made.slug).first();
  assert.ok(row.passcode_hash);
  assert.ok(!JSON.stringify(row).includes(made.passcode));
  const list = await call('GET', '/api/garages', undefined, await owner());
  assert.ok(!list.text.includes(made.passcode));
  assert.ok(!list.text.includes(row.passcode_hash));
});

test('the owner sees every garage with its link and customer count', async () => {
  const { call, owner, signIn, newGarage } = app();
  const made = await newGarage();
  await call('POST', '/api/customers', CUSTOMER, (await signIn(made.slug, made.passcode)).headers);
  const list = (await call('GET', '/api/garages', undefined, await owner())).json.garages;
  assert.equal(list.length, 2);
  assert.deepEqual(list.map(g => g.slug), ['demo', made.slug]);
  const mine = list.find(g => g.slug === made.slug);
  assert.equal(mine.name, 'Bell Lane Garage');
  assert.equal(mine.link, '/g/' + made.slug);
  assert.equal(mine.customers, 1);
  assert.equal(mine.locked, false);
});

test('a garage cannot list or add garages, or issue passcodes', async () => {
  const { call, signIn, newGarage } = app();
  const made = await newGarage();
  const asGarage = (await signIn(made.slug, made.passcode)).headers;
  assert.equal((await call('GET', '/api/garages', undefined, asGarage)).status, 403);
  assert.equal((await call('POST', '/api/garages', { name: 'X', phone: '01632 960555' }, asGarage)).status, 403);
  assert.equal((await call('POST', `/api/garages/${made.id}/passcode`, {}, asGarage)).status, 403);
});

test('the owner looks at one garage at a time by choosing it', async () => {
  const { call, owner, signIn, newGarage } = app();
  const made = await newGarage();
  await call('POST', '/api/customers', CUSTOMER, (await signIn(made.slug, made.passcode)).headers);
  const asOwner = await owner();
  const chosen = (await call('GET', '/api/state', undefined, { ...asOwner, 'x-garage': made.slug })).json;
  assert.equal(chosen.garage.name, 'Bell Lane Garage');
  assert.equal(chosen.customers.length, 1);
  const byDefault = (await call('GET', '/api/state', undefined, asOwner)).json;
  assert.equal(byDefault.garage.name, 'Riverside Motors');
});

test('a new passcode replaces the old one, ends old sign-ins and clears a lock', async () => {
  const { call, owner, signIn, newGarage } = app();
  const made = await newGarage();
  const before = (await signIn(made.slug, made.passcode)).headers;
  for (let i = 0; i < 5; i++) await signIn(made.slug, 'wrong');
  const res = await call('POST', `/api/garages/${made.id}/passcode`, {}, await owner());
  assert.equal(res.status, 200);
  assert.notEqual(res.json.passcode, made.passcode);
  assert.equal((await call('GET', '/api/state', undefined, before)).status, 401);
  assert.equal((await signIn(made.slug, made.passcode)).res.status, 401);
  assert.equal((await signIn(made.slug, res.json.passcode)).res.status, 200);
});

test('the demo garage still signs in with the demo passcode', async () => {
  const { call, signIn } = app();
  const { res, headers } = await signIn('demo', 'demo-pass');
  assert.equal(res.status, 200);
  assert.equal((await call('GET', '/api/state', undefined, headers)).json.garage.name, 'Riverside Motors');
});

test('each garage has its own page address, and the bare address goes to the demo', async () => {
  const { call, newGarage } = app();
  const made = await newGarage();
  const page = await call('GET', made.link);
  assert.equal(page.status, 200);
  assert.match(page.text, /MOTs coming up/);
  const root = await call('GET', '/');
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/g/demo');
});

test('only the demo garage can be reset', async () => {
  const { call, owner, signIn, newGarage } = app();
  const made = await newGarage();
  await call('POST', '/api/customers', CUSTOMER, (await signIn(made.slug, made.passcode)).headers);
  const asOwner = await owner();
  assert.equal((await call('POST', '/api/reset', {}, { ...asOwner, 'x-garage': made.slug })).status, 400);
  assert.equal((await call('GET', '/api/state', undefined, { ...asOwner, 'x-garage': made.slug })).json.customers.length, 1);
  assert.equal((await call('POST', '/api/reset', {}, asOwner)).status, 200);
});

test('the nightly check prepares reminders for every garage', async () => {
  const { env, call, signIn, newGarage } = app();
  const made = await newGarage();
  const asGarage = (await signIn(made.slug, made.passcode)).headers;
  await call('POST', '/api/customers', { ...CUSTOMER, motDue: addDays(TODAY, 7) }, asGarage);
  await worker.scheduled({}, env);
  const state = (await call('GET', '/api/state', undefined, asGarage)).json;
  assert.equal(state.messages.filter(m => m.to_name === 'Ann Bell').length, 1);
});

test('upgrading a version 4 database keeps its data and makes the first garage the demo', async () => {
  const { env, call, signIn } = app();
  const before = (await call('GET', '/api/state', undefined, (await signIn('demo', 'demo-pass')).headers)).json.customers.length;
  for (const column of ['slug', 'passcode_salt', 'passcode_hash', 'failed_attempts', 'locked_until']) {
    await env.DB.exec('DROP INDEX IF EXISTS garages_slug');
    await env.DB.exec(`ALTER TABLE garages DROP COLUMN ${column}`);
  }
  await env.DB.exec("UPDATE meta SET value = '4' WHERE key = 'schema_version'");
  const db = env.DB;
  const again = { ...PASSCODES, DB: { prepare: sql => db.prepare(sql), batch: list => db.batch(list), exec: sql => db.exec(sql) } };
  const login = await worker.fetch(new Request('https://up.test/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: 'demo', passcode: 'demo-pass' }) }), again, {});
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const state = await (await worker.fetch(new Request('https://up.test/api/state', { headers: { cookie, 'x-garage': 'demo' } }), again, {})).json();
  assert.equal(state.customers.length, before);
  assert.equal((await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first()).value, '5');
});

test('the owner page has a place to add garages', async () => {
  const { call } = app();
  const page = await call('GET', '/owner');
  assert.match(page.text, /Add a garage/);
});
