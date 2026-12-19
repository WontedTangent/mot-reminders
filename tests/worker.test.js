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

test('the garage page is served at its own address', async () => {
  const { call } = app();
  const res = await call('GET', '/g/demo');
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
  assert.equal(json.customers.length, 16);
  assert.equal(json.today, TODAY);
  const priya = byName(json, 'Priya Shah');
  assert.deepEqual(
    { days: priya.days, status: priya.status, reg: priya.regShown, mobile: priya.mobileShown },
    { days: 30, status: 'due-soon', reg: 'MT21 KXA', mobile: '07700 900123' }
  );
  assert.deepEqual(json.counts, { customers: 16, dueNow: 4, dueSoon: 6, overdue: 2, messages: 0, toCall: 0 });
  assert.deepEqual(
    ['Priya Shah', 'Rachel Okonkwo', 'Dev Patel', 'Brian Holt', 'Irene Maddox'].map(n => byName(json, n).reach),
    ['sms', 'email', 'both', 'call', 'call']
  );
  assert.equal(byName(json, 'Brian Holt').contact, '01632 960456 (landline)');
  assert.equal(byName(json, 'Irene Maddox').contact, 'No phone or email');
  assert.equal(byName(json, 'Dev Patel').contact, '07700 900615 · dev.patel@example.com');
});

test('customers come back soonest-due first, with overdue ones after them', async () => {
  const { call } = app();
  const { json } = await call('GET', '/api/state');
  assert.deepEqual(json.customers.map(c => c.days), [3, 6, 7, 7, 14, 21, 25, 28, 30, 30, 45, 90, 180, 250, -5, -20]);
});

test('running the check queues dry-run texts and emails, and builds the call list', async () => {
  const { call } = app();
  const run = await call('POST', '/api/run', {});
  assert.equal(run.status, 200);
  assert.deepEqual([run.json.created, run.json.calls], [8, 2]);
  const { json } = await call('GET', '/api/state');
  assert.equal(json.messages.length, 8);
  assert.ok(json.messages.every(m => m.status === 'dry_run'));
  const toPriya = json.messages.find(m => m.to_name === 'Priya Shah');
  assert.deepEqual([toPriya.channel, toPriya.stage, toPriya.toShown, toPriya.parts], ['sms', 30, '07700 900123', 1]);
  assert.match(toPriya.body, /^Hi Priya, the MOT on your MT21 KXA is due on .+\. Call Riverside Motors on 01632 960123 to book\. Reply STOP to opt out\.$/);
  const toMegan = json.messages.find(m => m.to_name === 'Megan Hughes'); // 3 days away
  assert.equal(toMegan.stage, 7);
  assert.equal(json.messages.some(m => m.to_name === 'Owen Pritchard'), false, 'opted out');
  assert.equal(json.messages.some(m => m.to_name === 'Callum Reid'), false, 'already overdue');
  assert.deepEqual(json.counts.messages, 8);
});

test('a customer with only an email gets an email, and one with both gets a text and an email', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  const { json } = await call('GET', '/api/state');
  const toRachel = json.messages.filter(m => m.to_name === 'Rachel Okonkwo');
  assert.equal(toRachel.length, 1);
  assert.deepEqual([toRachel[0].channel, toRachel[0].toShown], ['email', 'rachel.okonkwo@example.com']);
  assert.match(toRachel[0].subject, /^MOT reminder for HN18 FKD: due /);
  assert.match(toRachel[0].body, /^Hi Rachel,\n\nThe MOT on your HN18 FKD is due on /);
  assert.match(toRachel[0].body, /To stop these reminders, just reply to this email\./);
  assert.deepEqual(json.messages.filter(m => m.to_name === 'Dev Patel').map(m => m.channel).sort(), ['email', 'sms']);
});

test('customers with no mobile or email go on the call list, and can be ticked off', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  let { json } = await call('GET', '/api/state');
  assert.deepEqual(json.calls.map(c => c.to_name).sort(), ['Brian Holt', 'Irene Maddox']);
  const brian = json.calls.find(c => c.to_name === 'Brian Holt');
  assert.deepEqual([brian.phoneShown, brian.regShown, brian.status, brian.stage], ['01632 960456', 'KP12 WLG', 'to_call', 7]);
  assert.equal(json.calls.find(c => c.to_name === 'Irene Maddox').phoneShown, '');
  assert.equal(json.counts.toCall, 2);
  assert.equal(json.messages.some(m => m.to_name === 'Brian Holt'), false, 'not in the texts list');

  assert.equal((await call('POST', `/api/calls/${brian.id}`, { done: true })).status, 200);
  ({ json } = await call('GET', '/api/state'));
  assert.equal(json.calls.find(c => c.to_name === 'Brian Holt').status, 'called');
  assert.equal(json.counts.toCall, 1);
  assert.equal(json.calls[0].to_name, 'Irene Maddox', 'still-to-ring first');
  await call('POST', `/api/calls/${brian.id}`, { done: false });
  ({ json } = await call('GET', '/api/state'));
  assert.equal(json.counts.toCall, 2);
  assert.equal((await call('POST', '/api/calls/99999', { done: true })).status, 404);
  const text = json.messages[0];
  assert.equal((await call('POST', `/api/calls/${text.id}`, { done: true })).status, 404, 'a text is not a call');
});

test('the garage can choose text only, or email only, for customers with both', async () => {
  const { call } = app();
  const base = { name: 'Riverside Motors', phone: '01632 960123', reminderDays: [30, 7], template: 'x' };
  assert.equal((await call('POST', '/api/settings', { ...base, bothRule: 'email' })).status, 200);
  await call('POST', '/api/run', {});
  const { json } = await call('GET', '/api/state');
  assert.equal(json.garage.bothRule, 'email');
  assert.deepEqual(json.messages.filter(m => m.to_name === 'Dev Patel').map(m => m.channel), ['email']);
  assert.equal((await call('POST', '/api/settings', { ...base, bothRule: 'carrier pigeon' })).status, 400);
});

test('the email wording can be changed', async () => {
  const { call } = app();
  const res = await call('POST', '/api/settings', { name: 'Riverside Motors', phone: '01632 960123', reminderDays: [30, 7], template: 'x', emailTemplate: 'Dear {name},\nYour MOT is due {date}.\n{garage}' });
  assert.equal(res.status, 200);
  await call('POST', '/api/run', {});
  const { json } = await call('GET', '/api/state');
  const toRachel = json.messages.find(m => m.to_name === 'Rachel Okonkwo');
  assert.match(toRachel.body, /^Dear Rachel,\nYour MOT is due .+\.\nRiverside Motors\n\nTo stop these reminders, just reply to this email\.$/);
  assert.equal(json.garage.emailTemplate, 'Dear {name},\nYour MOT is due {date}.\n{garage}');
  assert.match(json.preview.emailBody, /^Dear Priya,/);
  assert.match(json.preview.emailSubject, /^MOT reminder for MT21 KXA/);
  assert.equal(json.preview.sms.startsWith('x'), true);
});

test('running the check twice on the same day queues nothing new', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  const again = await call('POST', '/api/run', {});
  assert.deepEqual([again.json.created, again.json.calls], [0, 0]);
});

test('with a pretend date, a customer gets the 30-day text and later the 7-day text, once each', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  const later = addDays(TODAY, 23);
  await call('POST', '/api/run', { today: later });
  await call('POST', '/api/run', { today: addDays(TODAY, 24) });
  const { json } = await call('GET', '/api/state?today=' + later);
  const toPriya = json.messages.filter(m => m.to_name === 'Priya Shah').map(m => m.stage).sort((a, b) => a - b);
  assert.deepEqual(json.calls.filter(c => c.to_name === 'Irene Maddox').map(c => c.stage).sort((a, b) => a - b), [7, 30], 'call list follows the same stages');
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
    [{ name: '', phone: '07700 900999', reg: 'AB12 CDE', motDue: '01/06/2027' }, /name/i],
    [{ name: 'Ann', phone: '12345', reg: 'AB12 CDE', motDue: '01/06/2027' }, /phone/i],
    [{ name: 'Ann', phone: '07700 900999', email: 'ann@', reg: 'AB12 CDE', motDue: '01/06/2027' }, /email/i],
    [{ name: 'Ann', phone: '07700 900999', reg: '!!', motDue: '01/06/2027' }, /registration/i],
    [{ name: 'Ann', phone: '07700 900999', reg: 'AB12 CDE', motDue: 'June' }, /date/i]
  ];
  for (const [body, pattern] of cases) {
    const res = await call('POST', '/api/customers', body);
    assert.equal(res.status, 400);
    assert.match(res.json.error, pattern);
  }
});

test('adding a customer stores tidy values', async () => {
  const { call } = app();
  const res = await call('POST', '/api/customers', { name: ' Ann Bell ', phone: '07700 900999', email: ' Ann@Example.com', reg: 'ab12 cde', motDue: '01/06/2027' });
  assert.equal(res.status, 200);
  const { json } = await call('GET', '/api/state');
  const ann = byName(json, 'Ann Bell');
  assert.deepEqual([ann.mobile, ann.email, ann.reg, ann.mot_due, ann.reach], ['+447700900999', 'ann@example.com', 'AB12CDE', '2027-06-01', 'both']);
});

test('a customer can be added with a landline, an email, or no contact details at all', async () => {
  const { call } = app();
  assert.equal((await call('POST', '/api/customers', { name: 'Lan Line', phone: '01632 960999', reg: 'AA11 AAA', motDue: '01/06/2027' })).status, 200);
  assert.equal((await call('POST', '/api/customers', { name: 'E Mail', email: 'e@example.com', reg: 'BB11 BBB', motDue: '01/06/2027' })).status, 200);
  assert.equal((await call('POST', '/api/customers', { name: 'No Details', reg: 'CC11 CCC', motDue: '01/06/2027' })).status, 200);
  const { json } = await call('GET', '/api/state');
  assert.deepEqual(['Lan Line', 'E Mail', 'No Details'].map(n => byName(json, n).reach), ['call', 'email', 'call']);
  assert.equal(byName(json, 'Lan Line').landline, '01632960999');
});

test('adding a car that is already on the list updates it instead of duplicating it', async () => {
  const { call } = app();
  await call('POST', '/api/customers', { name: 'Priya S', phone: '07700 900123', reg: 'MT21 KXA', motDue: '01/06/2027' });
  const { json } = await call('GET', '/api/state');
  assert.equal(json.customers.length, 16);
  assert.equal(json.customers.find(c => c.reg === 'MT21KXA').mot_due, '2027-06-01');
});

test('a pasted list imports the good rows and reports the bad ones by line', async () => {
  const { call } = app();
  const text = 'Name,Phone,Email,Reg,MOT due\nAnn Bell,07700 900999,ann@example.com,AB12 CDE,01/06/2027\nBob,12345,,XY12 ZZZ,01/06/2027\nCy Dale,,,ZZ12 YYY,01/06/2027\n';
  const res = await call('POST', '/api/customers/import', { text });
  assert.equal(res.status, 200);
  assert.equal(res.json.imported, 2);
  assert.deepEqual(res.json.errors, [{ line: 3, problem: 'phone number is not a UK number' }]);
  const { json } = await call('GET', '/api/state');
  assert.equal(json.customers.length, 18);
  assert.equal(byName(json, 'Ann Bell').email, 'ann@example.com');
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

test('an opted-out customer with no contact details is not put on the call list either', async () => {
  const { call } = app();
  let { json } = await call('GET', '/api/state');
  await call('POST', `/api/customers/${byName(json, 'Irene Maddox').id}`, { optedOut: true });
  await call('POST', '/api/run', {});
  ({ json } = await call('GET', '/api/state'));
  assert.deepEqual(json.calls.map(c => c.to_name), ['Brian Holt']);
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
  await call('DELETE', `/api/customers/${byName(json, 'Brian Holt').id}`);
  ({ json } = await call('GET', '/api/state'));
  assert.equal(json.calls.some(c => c.to_name === 'Brian Holt'), false, 'call list entry goes too');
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
  for (const bad of [{ name: '' }, { phone: 'call me' }, { reminderDays: [] }, { reminderDays: [0] }, { reminderDays: [400] }, { reminderDays: ['7'] }, { template: 'x'.repeat(500) }, { emailTemplate: 'x'.repeat(1500) }]) {
    const res = await call('POST', '/api/settings', { ...good, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('reset puts the invented customers and default settings back', async () => {
  const { call } = app();
  await call('POST', '/api/settings', { name: 'Other', phone: '01632 960777', reminderDays: [14], template: 'x' });
  await call('POST', '/api/customers', { name: 'Ann Bell', phone: '07700 900999', reg: 'AB12 CDE', motDue: '01/06/2027' });
  await call('POST', '/api/run', {});
  assert.equal((await call('POST', '/api/reset', {})).status, 200);
  const { json } = await call('GET', '/api/state');
  assert.equal(json.garage.name, 'Riverside Motors');
  assert.equal(json.garage.bothRule, 'both');
  assert.equal(json.customers.length, 16);
  assert.equal(json.messages.length, 0);
  assert.equal(json.calls.length, 0);
});

test('with a passcode set, the data needs signing in first', async () => {
  const { call } = app({ DEMO_PASSCODE: 'spanner-42' });
  assert.equal((await call('GET', '/g/demo')).status, 200, 'the page itself always loads');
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
  assert.equal(json.messages.length, 8);
  assert.equal(json.calls.length, 2);
  assert.ok(json.messages.every(m => m.run_date === TODAY));
});

test('the nightly schedule works on a brand-new database too', async () => {
  const { env, call } = app();
  await worker.scheduled({}, env, {});
  const { json } = await call('GET', '/api/state');
  assert.equal(json.customers.length, 16);
});

test('a database left by the first version of the demo is upgraded on first use', async () => {
  const { env, call } = app();
  await env.DB.exec("CREATE TABLE garages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, reminder_days TEXT NOT NULL, template TEXT NOT NULL)");
  await env.DB.exec("CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, garage_id INTEGER NOT NULL, name TEXT NOT NULL, mobile TEXT NOT NULL, reg TEXT NOT NULL, mot_due TEXT NOT NULL, opted_out INTEGER NOT NULL DEFAULT 0)");
  await env.DB.exec("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, garage_id INTEGER NOT NULL, customer_id INTEGER NOT NULL, stage INTEGER NOT NULL, mot_due TEXT NOT NULL, body TEXT NOT NULL)");
  await env.DB.exec("INSERT INTO garages (name, phone, reminder_days, template) VALUES ('Old', '1', '[30,7]', 'x')");
  const { status, json } = await call('GET', '/api/state');
  assert.equal(status, 200);
  assert.equal(json.garage.name, 'Riverside Motors');
  assert.equal(json.customers.length, 16);
  assert.equal((await call('POST', '/api/run', {})).json.created, 8);
});

// ---------- the plain garage page, the owner's view, and who may do what ----------

import { friendlyDate } from '../src/engine.js';

async function signIn(call, path, passcode) {
  const res = await call('POST', path, { passcode });
  return res.status === 200 ? res.headers.get('set-cookie').split(';')[0] : null;
}

test('the garage page is plain and has no test tools; the owner page has them', async () => {
  const { call } = app();
  const garagePage = await call('GET', '/g/demo');
  assert.match(garagePage.text, /MOTs coming up/);
  assert.equal(/Pretend today|Reset demo data|Run tonight/.test(garagePage.text), false);
  const ownerPage = await call('GET', '/owner');
  assert.equal(ownerPage.status, 200);
  assert.match(ownerPage.text, /Pretend today/);
  assert.match(ownerPage.text, /Owner/);
});

test('each customer shows what has been done for them', async () => {
  const { call } = app();
  let { json } = await call('GET', '/api/state');
  assert.equal(json.testMode, true);
  assert.deepEqual([byName(json, 'Priya Shah').lastAction.kind, byName(json, 'Priya Shah').inWindow], ['none', true]);
  assert.equal(byName(json, 'Marek Nowak').inWindow, false);
  await call('POST', '/api/run', {});
  ({ json } = await call('GET', '/api/state'));
  assert.deepEqual(byName(json, 'Priya Shah').lastAction, { kind: 'sent', channels: ['sms'], dateShown: friendlyDate(TODAY) });
  assert.deepEqual(byName(json, 'Dev Patel').lastAction.channels, ['sms', 'email']);
  assert.deepEqual(byName(json, 'Rachel Okonkwo').lastAction.channels, ['email']);
  const brian = byName(json, 'Brian Holt').lastAction;
  assert.equal(brian.kind, 'call');
  assert.equal(byName(json, 'Marek Nowak').lastAction.kind, 'none');
  await call('POST', `/api/calls/${brian.callId}`, { done: true });
  ({ json } = await call('GET', '/api/state'));
  assert.equal(byName(json, 'Brian Holt').lastAction.kind, 'called');
});

test('the garage can save its own details', async () => {
  const { call } = app();
  const res = await call('POST', '/api/details', { name: 'Bridge Street Garage', phone: '01632 960777', contactEmail: ' Boss@Example.com ' });
  assert.equal(res.status, 200);
  let { json } = await call('GET', '/api/state');
  assert.deepEqual([json.garage.name, json.garage.phone, json.garage.contactEmail], ['Bridge Street Garage', '01632 960777', 'boss@example.com']);
  assert.deepEqual(json.garage.reminderDays, [30, 7], 'other settings untouched');
  assert.equal((await call('POST', '/api/details', { name: 'B', phone: '01632 960777', contactEmail: 'not-an-email' })).status, 400);
  assert.equal((await call('POST', '/api/details', { name: '', phone: '01632 960777' })).status, 400);
  assert.equal((await call('POST', '/api/details', { name: 'B', phone: '01632 960777', contactEmail: '' })).status, 200);
  ({ json } = await call('GET', '/api/state'));
  assert.equal(json.garage.contactEmail, null);
});

test('the weekly summary is available in the owner view', async () => {
  const { call } = app();
  await call('POST', '/api/run', {});
  let res = await call('GET', '/api/summary');
  assert.equal(res.status, 200);
  assert.equal(res.json.to, null);
  assert.match(res.json.subject, /^MOT reminders for Riverside Motors: 7 prepared, 2 customers to ring$/);
  assert.match(res.json.body, /PLEASE RING THESE 2 CUSTOMERS/);
  assert.match(res.json.body, /go to https:\/\/demo\.test\n/);
  await call('POST', '/api/details', { name: 'Riverside Motors', phone: '01632 960123', contactEmail: 'boss@example.com' });
  res = await call('GET', '/api/summary');
  assert.equal(res.json.to, 'boss@example.com');
});

test('with both passcodes set, a garage cannot use the owner tools', async () => {
  const { call } = app({ DEMO_PASSCODE: 'garage-1', OWNER_PASSCODE: 'owner-2' });
  const cookie = await signIn(call, '/api/login', 'garage-1');
  assert.ok(cookie);
  assert.equal((await call('GET', '/api/state', undefined, { cookie })).status, 200);
  assert.equal((await call('POST', '/api/customers', { name: 'Ann', reg: 'AB12 CDE', motDue: '01/06/2027' }, { cookie })).status, 200);
  for (const [method, path, body] of [
    ['POST', '/api/run', {}], ['POST', '/api/reset', {}], ['GET', '/api/summary', undefined],
    ['POST', '/api/settings', { name: 'x', phone: '01632 960777', reminderDays: [7], template: 'x' }],
    ['GET', '/api/state?today=2027-01-01', undefined]
  ]) {
    assert.equal((await call(method, path, body, { cookie })).status, 403, path);
  }
  assert.equal(await signIn(call, '/api/owner/login', 'garage-1'), null, 'the garage passcode does not open the owner view');
  assert.equal(await signIn(call, '/api/login', 'owner-2'), null, 'and the owner passcode is not the garage one');
});

test('the owner can use everything', async () => {
  const { call } = app({ DEMO_PASSCODE: 'garage-1', OWNER_PASSCODE: 'owner-2' });
  assert.equal((await call('POST', '/api/owner/login', { passcode: 'nope' })).status, 401);
  const cookie = await signIn(call, '/api/owner/login', 'owner-2');
  assert.ok(cookie);
  assert.match(cookie, /^mot_owner=/);
  assert.equal(cookie.includes('owner-2'), false);
  assert.equal((await call('POST', '/api/run', {}, { cookie })).status, 200);
  assert.equal((await call('GET', '/api/state?today=2027-01-01', undefined, { cookie })).status, 200);
  assert.equal((await call('GET', '/api/summary', undefined, { cookie })).status, 200);
  assert.equal((await call('POST', '/api/reset', {}, { cookie })).status, 200);
});

test('with only the garage passcode set, the owner tools stay shut', async () => {
  const { call } = app({ DEMO_PASSCODE: 'garage-1' });
  const cookie = await signIn(call, '/api/login', 'garage-1');
  assert.equal((await call('POST', '/api/run', {}, { cookie })).status, 403);
  assert.equal((await call('POST', '/api/owner/login', { passcode: 'garage-1' })).status, 401);
});

test('a version 2 database keeps its customers when upgraded', async () => {
  const { env, call } = app();
  const db = env.DB;
  await db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  await db.exec("INSERT INTO meta (key, value) VALUES ('schema_version', '2')");
  await db.exec("CREATE TABLE garages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, reminder_days TEXT NOT NULL, template TEXT NOT NULL, email_template TEXT NOT NULL, both_rule TEXT NOT NULL DEFAULT 'both', created_at TEXT NOT NULL DEFAULT (datetime('now')))");
  await db.exec("CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, garage_id INTEGER NOT NULL REFERENCES garages(id), name TEXT NOT NULL, mobile TEXT, landline TEXT, email TEXT, reg TEXT NOT NULL, mot_due TEXT NOT NULL, opted_out INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))");
  await db.exec("CREATE UNIQUE INDEX customers_garage_reg ON customers (garage_id, reg)");
  await db.exec("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, garage_id INTEGER NOT NULL, customer_id INTEGER NOT NULL, channel TEXT NOT NULL, stage INTEGER NOT NULL, mot_due TEXT NOT NULL, to_name TEXT NOT NULL, to_address TEXT NOT NULL, reg TEXT NOT NULL, subject TEXT, body TEXT NOT NULL, parts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, run_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))");
  await db.exec("CREATE UNIQUE INDEX messages_once ON messages (customer_id, stage, mot_due, channel)");
  await db.exec("INSERT INTO garages (name, phone, reminder_days, template, email_template) VALUES ('Kept Garage', '01632 960000', '[30,7]', 'x', 'y')");
  await db.exec("INSERT INTO customers (garage_id, name, mobile, reg, mot_due) VALUES (1, 'Kept Customer', '+447700900001', 'KE11PTT', '2027-06-01')");
  const { status, json } = await call('GET', '/api/state');
  assert.equal(status, 200);
  assert.equal(json.garage.name, 'Kept Garage');
  assert.deepEqual(json.customers.map(c => c.name), ['Kept Customer']);
  assert.equal(json.garage.contactEmail, null);
  assert.equal((await call('POST', '/api/details', { name: 'Kept Garage', phone: '01632 960000', contactEmail: 'k@example.com' })).status, 200);
});
