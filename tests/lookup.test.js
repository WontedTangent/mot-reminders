import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeD1 } from './helpers/d1.js';
import { todayInLondon, addDays, fullDate } from '../src/engine.js';
import { DVLA_TEST_URL } from '../src/dvla.js';

const TODAY = todayInLondon();
const KEYS = { DVLA_TEST_KEY: 'test-key', DVLA_GAP_MS: '0' };

function app(extraEnv = {}) {
  const env = { DB: makeD1(), ...extraEnv };
  async function call(method, path, body, headers = {}) {
    const init = { method, headers: { ...headers } };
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
  return { env, call };
}

// Stands in for DVLA while one test runs. `answers` maps a registration to { status, body };
// anything else is "not found". Returns the list of registrations that were asked about.
async function withDvla(answers, run) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, DVLA_TEST_URL, 'only DVLA should be called');
    const reg = JSON.parse(init.body).registrationNumber;
    asked.push({ reg, key: init.headers['x-api-key'] });
    const answer = typeof answers === 'function' ? answers(reg) : answers[reg];
    const { status, body } = answer || { status: 404, body: {} };
    return new Response(JSON.stringify(body || {}), { status });
  };
  try {
    await run(asked);
  } finally {
    globalThis.fetch = real;
  }
  return asked;
}

const found = motExpiryDate => ({ status: 200, body: { motStatus: 'Valid', motExpiryDate, make: 'FORD' } });
const byName = (state, name) => state.customers.find(c => c.name === name);
const NEW = { name: 'Ann Bell', phone: '07700 900999', reg: 'AA19 MOT' };

test('the page data says whether the MOT date can be looked up', async () => {
  assert.equal((await app().call('GET', '/api/state')).json.canLookUp, false);
  assert.equal((await app(KEYS).call('GET', '/api/state')).json.canLookUp, true);
});

test('a customer added with only a registration gets the MOT date from DVLA', async () => {
  const { call } = app(KEYS);
  const due = addDays(TODAY, 200);
  const asked = await withDvla({ AA19MOT: found(due) }, async () => {
    const res = await call('POST', '/api/customers', NEW);
    assert.equal(res.status, 200);
    assert.equal(res.json.lookedUp, true);
    assert.equal(res.json.motDue, due);
    assert.equal(res.json.dueShown, fullDate(due));
    assert.match(res.json.dueShown, /\b20\d\d$/, 'a date months away needs its year');
  });
  assert.deepEqual(asked, [{ reg: 'AA19MOT', key: 'test-key' }]);
  const state = (await call('GET', '/api/state')).json;
  assert.equal(byName(state, 'Ann Bell').mot_due, due);
});

test('when the garage types the date, DVLA is not asked', async () => {
  const { call } = app(KEYS);
  const asked = await withDvla({}, async () => {
    const res = await call('POST', '/api/customers', { ...NEW, motDue: addDays(TODAY, 50) });
    assert.equal(res.status, 200);
    assert.notEqual(res.json.lookedUp, true);
  });
  assert.equal(asked.length, 0);
});

test('without a DVLA key the date must be typed, and nothing is looked up', async () => {
  const { call } = app();
  const asked = await withDvla({}, async () => {
    const res = await call('POST', '/api/customers', NEW);
    assert.equal(res.status, 400);
    assert.match(res.json.error, /date/i);
  });
  assert.equal(asked.length, 0);
});

test('a registration DVLA does not know is refused in plain words and not saved', async () => {
  const { call } = app(KEYS);
  await withDvla({}, async () => {
    const res = await call('POST', '/api/customers', NEW);
    assert.equal(res.status, 400);
    assert.match(res.json.error, /DVLA does not know that registration/);
    assert.match(res.json.error, /type the date/i);
  });
  assert.equal(byName((await call('GET', '/api/state')).json, 'Ann Bell'), undefined);
});

test('a vehicle with no MOT date at DVLA asks the garage to type it', async () => {
  const { call } = app(KEYS);
  await withDvla({ AA19MOT: { status: 200, body: { motStatus: 'No details held by DVLA' } } }, async () => {
    const res = await call('POST', '/api/customers', NEW);
    assert.equal(res.status, 400);
    assert.match(res.json.error, /DVLA has no MOT date/);
  });
});

test('when DVLA cannot be reached the garage is asked to type the date or try again', async () => {
  const { call } = app(KEYS);
  for (const status of [429, 503]) {
    await withDvla({ AA19MOT: { status, body: {} } }, async () => {
      const res = await call('POST', '/api/customers', NEW);
      assert.equal(res.status, 400);
      assert.match(res.json.error, /could not check with DVLA/);
    });
  }
});

test('a bad name or phone number is refused before DVLA is asked', async () => {
  const { call } = app(KEYS);
  const asked = await withDvla({ AA19MOT: found(addDays(TODAY, 200)) }, async () => {
    assert.equal((await call('POST', '/api/customers', { ...NEW, phone: '999' })).status, 400);
    assert.equal((await call('POST', '/api/customers', { ...NEW, name: '' })).status, 400);
  });
  assert.equal(asked.length, 0);
});

test('the owner can check a registration; a garage cannot', async () => {
  const { call } = app({ ...KEYS, DEMO_PASSCODE: 'garage-pass', OWNER_PASSCODE: 'owner-pass' });
  const garage = (await call('POST', '/api/login', { passcode: 'garage-pass' })).headers.get('set-cookie').split(';')[0];
  const owner = (await call('POST', '/api/owner/login', { passcode: 'owner-pass' })).headers.get('set-cookie').split(';')[0];
  await withDvla({ AA19MOT: found('2027-11-02') }, async () => {
    assert.equal((await call('POST', '/api/lookup', { reg: 'AA19 MOT' }, { cookie: garage })).status, 403);
    const res = await call('POST', '/api/lookup', { reg: 'AA19 MOT' }, { cookie: owner });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { mode: 'test', outcome: 'found', motDue: '2027-11-02', motStatus: 'Valid', make: 'FORD', colour: null });
  });
});

test('the owner check says so when no key is set', async () => {
  const res = await app().call('POST', '/api/lookup', { reg: 'AA19 MOT' });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /key/i);
});

// ---------- the nightly check ----------

test('before reminding, the nightly check asks DVLA, and a renewed MOT means no reminder', async () => {
  const { env, call } = app(KEYS);
  await call('POST', '/api/customers', { ...NEW, motDue: addDays(TODAY, 7) });
  const newDue = addDays(TODAY, 372);
  const asked = await withDvla({ AA19MOT: found(newDue) }, async () => {
    await worker.scheduled({}, env);
  });
  assert.ok(asked.some(a => a.reg === 'AA19MOT'));
  const state = (await call('GET', '/api/state')).json;
  assert.equal(byName(state, 'Ann Bell').mot_due, newDue);
  assert.equal(state.messages.filter(m => m.to_name === 'Ann Bell').length, 0);
});

test('when DVLA agrees with the date, the reminder is prepared as usual', async () => {
  const { env, call } = app(KEYS);
  const due = addDays(TODAY, 7);
  await call('POST', '/api/customers', { ...NEW, motDue: due });
  await withDvla({ AA19MOT: found(due) }, async () => {
    await worker.scheduled({}, env);
  });
  const state = (await call('GET', '/api/state')).json;
  assert.equal(byName(state, 'Ann Bell').mot_due, due);
  assert.equal(state.messages.filter(m => m.to_name === 'Ann Bell').length, 1);
});

test('a car whose MOT has run out gets its new date once it has passed', async () => {
  const { env, call } = app(KEYS);
  await call('POST', '/api/customers', { ...NEW, motDue: addDays(TODAY, -3) });
  const newDue = addDays(TODAY, 360);
  await withDvla({ AA19MOT: found(newDue) }, async () => {
    await worker.scheduled({}, env);
  });
  assert.equal(byName((await call('GET', '/api/state')).json, 'Ann Bell').mot_due, newDue);
});

test('a car is not asked about twice on the same day', async () => {
  const { env, call } = app(KEYS);
  await call('POST', '/api/customers', { ...NEW, motDue: addDays(TODAY, -3) });
  const first = await withDvla({}, async () => { await worker.scheduled({}, env); });
  assert.ok(first.some(a => a.reg === 'AA19MOT'));
  const second = await withDvla({}, async () => { await worker.scheduled({}, env); });
  assert.equal(second.length, 0);
});

test('when DVLA does not know a car, its date is left alone and reminders still go', async () => {
  const { env, call } = app(KEYS);
  const due = addDays(TODAY, 7);
  await call('POST', '/api/customers', { ...NEW, motDue: due });
  await withDvla({}, async () => { await worker.scheduled({}, env); });
  const state = (await call('GET', '/api/state')).json;
  assert.equal(byName(state, 'Ann Bell').mot_due, due);
  assert.equal(state.messages.filter(m => m.to_name === 'Ann Bell').length, 1);
});

test('when DVLA says slow down, the check stops asking but still prepares the reminders', async () => {
  const { env, call } = app(KEYS);
  await call('POST', '/api/customers', { ...NEW, motDue: addDays(TODAY, 7) });
  const asked = await withDvla(() => ({ status: 429, body: {} }), async () => {
    await worker.scheduled({}, env);
  });
  assert.equal(asked.length, 1);
  const state = (await call('GET', '/api/state')).json;
  assert.equal(state.messages.filter(m => m.to_name === 'Ann Bell').length, 1);
});

test('one night never asks DVLA about more than 40 cars', async () => {
  const { env, call } = app(KEYS);
  const lines = [];
  for (let i = 0; i < 60; i++) {
    lines.push(`Driver ${i}, 07700 900${String(100 + i)}, , AB${String(10 + (i % 80))} C${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}, ${addDays(TODAY, 7)}`);
  }
  const imported = (await call('POST', '/api/customers/import', { text: lines.join('\n') })).json;
  assert.equal(imported.imported, 60);
  const asked = await withDvla({}, async () => { await worker.scheduled({}, env); });
  assert.equal(asked.length, 40);
});

test('without a key the nightly check never calls DVLA', async () => {
  const { env, call } = app();
  await call('GET', '/api/state');
  const asked = await withDvla({}, async () => { await worker.scheduled({}, env); });
  assert.equal(asked.length, 0);
});

test('running the check by hand for a pretend date does not ask DVLA', async () => {
  const { call } = app(KEYS);
  const asked = await withDvla({}, async () => {
    assert.equal((await call('POST', '/api/run', { today: addDays(TODAY, 10) })).status, 200);
  });
  assert.equal(asked.length, 0);
});

test('running the check by hand for today asks DVLA and reports what changed', async () => {
  const { call } = app(KEYS);
  await call('POST', '/api/customers', { ...NEW, motDue: addDays(TODAY, 7) });
  await withDvla({ AA19MOT: found(addDays(TODAY, 372)) }, async () => {
    const res = await call('POST', '/api/run', {});
    assert.equal(res.status, 200);
    assert.equal(res.json.datesUpdated, 1);
    assert.ok(res.json.datesChecked >= 1);
  });
});

// ---------- upgrade and wording ----------

test('upgrading a version 3 database keeps its customers', async () => {
  const { env, call } = app();
  const before = (await call('GET', '/api/state')).json.customers.length;
  await env.DB.exec('ALTER TABLE customers DROP COLUMN dvla_checked');
  await env.DB.exec('DROP INDEX IF EXISTS garages_slug');
  for (const column of ['slug', 'passcode_salt', 'passcode_hash', 'failed_attempts', 'locked_until']) {
    await env.DB.exec(`ALTER TABLE garages DROP COLUMN ${column}`);
  }
  await env.DB.exec("UPDATE meta SET value = '3' WHERE key = 'schema_version'");
  const fresh = { DB: env.DB, ...KEYS };
  const res = await worker.fetch(new Request('https://upgrade.test/api/state'), { ...fresh, DB: wrap(env.DB) }, {});
  const state = await res.json();
  assert.equal(state.customers.length, before);
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first();
  assert.equal(row.value, '5');
  await env.DB.prepare('SELECT dvla_checked FROM customers LIMIT 1').first();
});

// A new object around the same database, so the Worker checks the schema again.
function wrap(db) {
  return { prepare: sql => db.prepare(sql), batch: list => db.batch(list), exec: sql => db.exec(sql) };
}

test('the garage page explains that the date can be left empty', async () => {
  const res = await app(KEYS).call('GET', '/g/demo');
  assert.match(res.text, /we will look it up/i);
});
