import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeD1 } from './helpers/d1.js';
import { todayInLondon, addDays } from '../src/engine.js';

const TODAY = todayInLondon();

function app(extraEnv = {}) {
  const env = { DB: makeD1(), ...extraEnv };
  async function call(method, path, body, headers = {}) {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
      if (!('content-type' in init.headers)) init.headers['content-type'] = 'application/json';
    }
    const response = await worker.fetch(new Request('https://demo.test' + path, init), env, {});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: response.status, json, text, headers: response.headers };
  }
  return { env, call };
}

const byName = (state, name) => state.customers.find(c => c.name === name);

test('the page is served at /', async () => {
  const { call } = app();
  const res = await call('GET', '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.text, /MOT Reminders/);
});

test('first use sets up the demo garage with invented customers', async () => {
  const { call } = app();
  const { status, json } = await call('GET', '/api/state');
  assert.equal(status, 200);
  assert.equal(json.garage.name, 'Riverside Motors');
  assert.deepEqual(json.garage.reminderDays, [30, 7]);
  assert.equal(json.customers.length, 12);
  assert.equal(json.today, TODAY);
  const priya = byName(json, 'Priya Shah');
  assert.deepEqual(
    { days: priya.days, status: priya.status, reg: priya.regShown, mobile: priya.mobileShown },
    { days: 30, status: 'due-soon', reg: 'MT21 KXA', mobile: '07700 900123' }
  );
  assert.deepEqual(json.counts, { customers: 12, dueNow: 2, dueSoon: 4, overdue: 2, texts: 0 });
});

test('customers come back soonest-due first, with overdue ones after them', async () => {
  const { call } = app();
  const { json } = await call('GET', '/api/state');
  assert.deepEqual(json.customers.map(c => c.days), [3, 7, 14, 21, 28, 30, 45, 90, 180, 250, -5, -20]);
});

test('running the check queues one dry-run text per customer who is due', async () => {
  const { call } = app();
  const run = await call('POST', '/api/run', {});
  assert.equal(run.status, 200);
  assert.equal(run.json.created, 5);
  const { json } = await call('GET', '/api/state');
  assert.equal(json.messages.length, 5);
  assert.ok(json.messages.every(m => m.status === 'dry_run'));
  const toPriya = json.messages.find(m => m.to_name === 'Priya Shah');
  assert.equal(toPriya.stage, 30);
  assert.match(toPriya.body, /^Hi Priya, the MOT on your MT21 KXA is due on .+\. Call Riverside Motors on 01632 960123 to book\. Reply STOP to opt out\.$/);
  assert.equal(toPriya.parts, 1);
  const toMegan = json.messages.find(m => m.to_name === 'Megan Hughes'); // 3 days away
  assert.equal(toMegan.stage, 7);
  assert.equal(json.messages.some(m => m.to_name === 'Owen Pritchard'), false, 'opted out');
  assert.equal(json.messages.some(m => m.to_name === 'Callum Reid'), false, 'already overdue');
});

test('running the check twice on the same day queues nothing new', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  const again = await call('POST', '/api/run', {});
  assert.equal(again.json.created, 0);
});

test('with a pretend date, a customer gets the 30-day text and later the 7-day text, once each', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  const later = addDays(TODAY, 23);
  await call('POST', '/api/run', { today: later });
  await call('POST', '/api/run', { today: addDays(TODAY, 24) });
  const { json } = await call('GET', '/api/state?today=' + later);
  const toPriya = json.messages.filter(m => m.to_name === 'Priya Shah').map(m => m.stage).sort((a, b) => a - b);
  assert.deepEqual(toPriya, [7, 30]);
  assert.equal(json.today, later);
  assert.equal(byName(json, 'Priya Shah').days, 7);
});

test('a bad pretend date is refused', async () => {
  const { call } = app();
  assert.equal((await call('POST', '/api/run', { today: 'tomorrow' })).status, 400);
  assert.equal((await call('GET', '/api/state?today=31-31-2027')).status, 400);
});

test('adding a customer checks each field and says what is wrong', async () => {
  const { call } = app();
  const cases = [
    [{ name: '', mobile: '07700 900999', reg: 'AB12 CDE', motDue: '01/06/2027' }, /name/i],
    [{ name: 'Ann', mobile: '01632 960111', reg: 'AB12 CDE', motDue: '01/06/2027' }, /mobile/i],
    [{ name: 'Ann', mobile: '07700 900999', reg: '!!', motDue: '01/06/2027' }, /registration/i],
    [{ name: 'Ann', mobile: '07700 900999', reg: 'AB12 CDE', motDue: 'June' }, /date/i]
  ];
  for (const [body, pattern] of cases) {
    const res = await call('POST', '/api/customers', body);
    assert.equal(res.status, 400);
    assert.match(res.json.error, pattern);
  }
});

test('adding a customer stores tidy values', async () => {
  const { call } = app();
  const res = await call('POST', '/api/customers', { name: ' Ann Bell ', mobile: '07700 900999', reg: 'ab12 cde', motDue: '01/06/2027' });
  assert.equal(res.status, 200);
  const { json } = await call('GET', '/api/state');
  const ann = byName(json, 'Ann Bell');
  assert.deepEqual([ann.mobile, ann.reg, ann.mot_due], ['+447700900999', 'AB12CDE', '2027-06-01']);
});

test('adding a car that is already on the list updates it instead of duplicating it', async () => {
  const { call } = app();
  await call('POST', '/api/customers', { name: 'Priya S', mobile: '07700 900123', reg: 'MT21 KXA', motDue: '01/06/2027' });
  const { json } = await call('GET', '/api/state');
  assert.equal(json.customers.length, 12);
  assert.equal(json.customers.find(c => c.reg === 'MT21KXA').mot_due, '2027-06-01');
});

test('a pasted list imports the good rows and reports the bad ones by line', async () => {
  const { call } = app();
  const text = 'Name,Mobile,Reg,MOT due\nAnn Bell,07700 900999,AB12 CDE,01/06/2027\nBob,01632 960111,XY12 ZZZ,01/06/2027\n';
  const res = await call('POST', '/api/customers/import', { text });
  assert.equal(res.status, 200);
  assert.equal(res.json.imported, 1);
  assert.deepEqual(res.json.errors, [{ line: 3, problem: 'mobile number is not a UK mobile' }]);
  const { json } = await call('GET', '/api/state');
  assert.equal(json.customers.length, 13);
});

test('an opted-out customer gets nothing, and can be opted back in', async () => {
  const { call } = app();
  let { json } = await call('GET', '/api/state');
  const priya = byName(json, 'Priya Shah');
  assert.equal((await call('POST', `/api/customers/${priya.id}`, { optedOut: true })).status, 200);
  await call('POST', '/api/run', {});
  ({ json } = await call('GET', '/api/state'));
  assert.equal(json.messages.some(m => m.to_name === 'Priya Shah'), false);
  await call('POST', `/api/customers/${priya.id}`, { optedOut: false });
  const run = await call('POST', '/api/run', {});
  assert.equal(run.json.created, 1);
});

test('when the due date moves on a year, reminders start again', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  let { json } = await call('GET', '/api/state');
  const priya = byName(json, 'Priya Shah');
  const nextDue = addDays(priya.mot_due, 365);
  assert.equal((await call('POST', `/api/customers/${priya.id}`, { motDue: nextDue })).status, 200);
  assert.equal((await call('POST', '/api/run', {})).json.created, 0, 'nothing yet: a year away');
  const run = await call('POST', '/api/run', { today: addDays(nextDue, -30) });
  ({ json } = await call('GET', '/api/state'));
  assert.equal(json.messages.filter(m => m.to_name === 'Priya Shah' && m.stage === 30).length, 2);
  assert.ok(run.json.created >= 1);
});

test('deleting a customer removes them and their texts', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  let { json } = await call('GET', '/api/state');
  const priya = byName(json, 'Priya Shah');
  assert.equal((await call('DELETE', `/api/customers/${priya.id}`)).status, 200);
  ({ json } = await call('GET', '/api/state'));
  assert.equal(byName(json, 'Priya Shah'), undefined);
  assert.equal(json.messages.some(m => m.to_name === 'Priya Shah'), false);
  assert.equal((await call('DELETE', '/api/customers/99999')).status, 404);
});

test('settings change the wording of new texts', async () => {
  const { call } = app();
  const res = await call('POST', '/api/settings', { name: 'Bridge Street Garage', phone: '01632 960777', reminderDays: [14], template: '{name}, MOT for {reg} due {date}. Ring {garage}: {phone}.' });
  assert.equal(res.status, 200);
  await call('POST', '/api/run', {});
  const { json } = await call('GET', '/api/state');
  assert.deepEqual(json.garage.reminderDays, [14]);
  const toTom = json.messages.find(m => m.to_name === 'Tom Whitaker'); // 14 days away
  assert.match(toTom.body, /^Tom, MOT for PJ15 VHC due .+\. Ring Bridge Street Garage: 01632 960777\. Reply STOP to opt out\.$/);
  assert.equal(json.messages.some(m => m.to_name === 'Priya Shah'), false, '30 days is outside a 14-day reminder');
});

test('settings that make no sense are refused', async () => {
  const { call } = app();
  const good = { name: 'G', phone: '01632 960777', reminderDays: [30, 7], template: 'x' };
  for (const bad of [{ name: '' }, { phone: 'call me' }, { reminderDays: [] }, { reminderDays: [0] }, { reminderDays: [400] }, { reminderDays: ['7'] }, { template: 'x'.repeat(500) }]) {
    const res = await call('POST', '/api/settings', { ...good, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('reset puts the invented customers and default settings back', async () => {
  const { call } = app();
  await call('POST', '/api/settings', { name: 'Other', phone: '01632 960777', reminderDays: [14], template: 'x' });
  await call('POST', '/api/customers', { name: 'Ann Bell', mobile: '07700 900999', reg: 'AB12 CDE', motDue: '01/06/2027' });
  await call('POST', '/api/run', {});
  assert.equal((await call('POST', '/api/reset', {})).status, 200);
  const { json } = await call('GET', '/api/state');
  assert.equal(json.garage.name, 'Riverside Motors');
  assert.equal(json.customers.length, 12);
  assert.equal(json.messages.length, 0);
});

test('with a passcode set, the data needs signing in first', async () => {
  const { call } = app({ DEMO_PASSCODE: 'spanner-42' });
  assert.equal((await call('GET', '/')).status, 200, 'the page itself always loads');
  assert.equal((await call('GET', '/api/state')).status, 401);
  assert.equal((await call('POST', '/api/run', {})).status, 401);
  assert.equal((await call('POST', '/api/login', { passcode: 'wrong' })).status, 401);
  const login = await call('POST', '/api/login', { passcode: 'spanner-42' });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.equal(setCookie.includes('spanner-42'), false, 'the passcode itself is not in the cookie');
  const cookie = setCookie.split(';')[0];
  assert.equal((await call('GET', '/api/state', undefined, { cookie })).status, 200);
  assert.equal((await call('GET', '/api/state', undefined, { cookie: 'mot_demo=nonsense' })).status, 401);
});

test('changes must be sent as JSON', async () => {
  const { call } = app();
  const res = await call('POST', '/api/run', 'today=2027-01-01', { 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal(res.status, 415);
});

test('unknown addresses give 404', async () => {
  const { call } = app();
  assert.equal((await call('GET', '/api/nope')).status, 404);
  assert.equal((await call('GET', '/elsewhere')).status, 404);
});

test('the nightly schedule runs the check for today', async () => {
  const { env, call } = app();
  await call('GET', '/api/state'); // sets up the demo garage
  await worker.scheduled({}, env, {});
  const { json } = await call('GET', '/api/state');
  assert.equal(json.messages.length, 5);
  assert.ok(json.messages.every(m => m.run_date === TODAY));
});

test('the nightly schedule works on a brand-new database too', async () => {
  const { env, call } = app();
  await worker.scheduled({}, env, {});
  const { json } = await call('GET', '/api/state');
  assert.equal(json.customers.length, 12);
});
