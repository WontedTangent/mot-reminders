import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

const base = { id: 1, name: 'Priya Shah', mobile: '+447700900123', landline: null, email: null, reg: 'MT21KXA', mot_due: '2027-01-16', opted_out: 0 };
const garage = { name: 'Riverside Motors', phone: '01632 960123' };

test('normalisePhone tells mobiles from landlines', () => {
  assert.deepEqual(E.normalisePhone('07700 900123'), { mobile: '+447700900123', landline: null });
  assert.deepEqual(E.normalisePhone('01632 960123'), { mobile: null, landline: '01632960123' });
  assert.deepEqual(E.normalisePhone('+44 1632 960123'), { mobile: null, landline: '01632960123' });
  assert.deepEqual(E.normalisePhone('0161 496 0000'), { mobile: null, landline: '01614960000' });
});

test('normalisePhone rejects things that are not UK phone numbers', () => {
  assert.equal(E.normalisePhone('12345'), null);
  assert.equal(E.normalisePhone('call me'), null);
  assert.equal(E.normalisePhone('09011 234567'), null, 'premium rate');
});

test('normaliseEmail tidies an address and rejects non-addresses', () => {
  assert.equal(E.normaliseEmail('  Megan.Hughes@Example.com '), 'megan.hughes@example.com');
  assert.equal(E.normaliseEmail('megan@'), null);
  assert.equal(E.normaliseEmail('megan example.com'), null);
  assert.equal(E.normaliseEmail(''), null);
});

test('formatLandline shows a landline readably', () => {
  assert.equal(E.formatLandline('01632960123'), '01632 960123');
});

test('channelsFor: mobile only is a text, email only is an email, neither is a phone call', () => {
  assert.deepEqual(E.channelsFor(base, 'both'), ['sms']);
  assert.deepEqual(E.channelsFor({ ...base, mobile: null, email: 'p@example.com' }, 'both'), ['email']);
  assert.deepEqual(E.channelsFor({ ...base, mobile: null }, 'both'), ['call']);
  assert.deepEqual(E.channelsFor({ ...base, mobile: null, landline: '01632960123' }, 'both'), ['call']);
});

test('channelsFor: with both a mobile and an email, the garage chooses', () => {
  const both = { ...base, email: 'p@example.com' };
  assert.deepEqual(E.channelsFor(both, 'both'), ['sms', 'email']);
  assert.deepEqual(E.channelsFor(both, 'sms'), ['sms']);
  assert.deepEqual(E.channelsFor(both, 'email'), ['email']);
});

test('channelsFor: someone who opted out is not contacted at all', () => {
  assert.deepEqual(E.channelsFor({ ...base, opted_out: 1 }, 'both'), []);
  assert.deepEqual(E.channelsFor({ ...base, mobile: null, opted_out: 1 }, 'both'), []);
});

const pick = (customer, today, sent = [], rule = 'both') => E.pickReminders(customer, today, [30, 7], sent, rule);

test('pickReminders: nothing while the MOT is further away than the first reminder', () => {
  assert.deepEqual(pick(base, '2026-12-16'), []);
});

test('pickReminders: the 30-day reminder on the day it falls due', () => {
  assert.deepEqual(pick(base, '2026-12-17'), [{ stage: 30, days: 30, channel: 'sms' }]);
});

test('pickReminders: not sent twice for the same MOT', () => {
  assert.deepEqual(pick(base, '2026-12-18', [{ stage: 30, mot_due: '2027-01-16', channel: 'sms' }]), []);
});

test('pickReminders: then the 7-day reminder', () => {
  assert.deepEqual(pick(base, '2027-01-09', [{ stage: 30, mot_due: '2027-01-16', channel: 'sms' }]), [{ stage: 7, days: 7, channel: 'sms' }]);
});

test('pickReminders: a customer added late gets only the nearest reminder', () => {
  assert.deepEqual(pick(base, '2027-01-11'), [{ stage: 7, days: 5, channel: 'sms' }]);
  assert.deepEqual(pick(base, '2027-01-12', [{ stage: 7, mot_due: '2027-01-16', channel: 'sms' }]), []);
});

test('pickReminders: nothing once the due date has passed, or for someone who opted out', () => {
  assert.deepEqual(pick(base, '2027-01-17'), []);
  assert.deepEqual(pick({ ...base, opted_out: 1 }, '2026-12-17'), []);
});

test('pickReminders: reminders start again when the due date moves on a year', () => {
  const sent = [{ stage: 30, mot_due: '2027-01-16', channel: 'sms' }, { stage: 7, mot_due: '2027-01-16', channel: 'sms' }];
  assert.deepEqual(pick({ ...base, mot_due: '2028-01-16' }, '2027-12-17', sent), [{ stage: 30, days: 30, channel: 'sms' }]);
});

test('pickReminders: on the due date itself the last reminder can still go', () => {
  assert.deepEqual(pick(base, '2027-01-16'), [{ stage: 7, days: 0, channel: 'sms' }]);
});

test('pickReminders: a customer with a mobile and an email gets both, each once', () => {
  const both = { ...base, email: 'p@example.com' };
  assert.deepEqual(pick(both, '2026-12-17'), [{ stage: 30, days: 30, channel: 'sms' }, { stage: 30, days: 30, channel: 'email' }]);
  assert.deepEqual(pick(both, '2026-12-18', [{ stage: 30, mot_due: '2027-01-16', channel: 'sms' }]), [{ stage: 30, days: 29, channel: 'email' }]);
  assert.deepEqual(pick(both, '2026-12-17', [], 'email'), [{ stage: 30, days: 30, channel: 'email' }]);
});

test('pickReminders: no mobile or email puts the customer on the call list, once per stage', () => {
  const none = { ...base, mobile: null };
  assert.deepEqual(pick(none, '2026-12-17'), [{ stage: 30, days: 30, channel: 'call' }]);
  assert.deepEqual(pick(none, '2026-12-18', [{ stage: 30, mot_due: '2027-01-16', channel: 'call' }]), []);
});

test('renderEmail gives a subject and a body with the line breaks kept', () => {
  const email = E.renderEmail(E.DEFAULT_EMAIL_TEMPLATE, base, garage, 30);
  assert.equal(email.subject, 'MOT reminder for MT21 KXA: due Sat 16 Jan');
  assert.equal(
    email.body,
    'Hi Priya,\n\nThe MOT on your MT21 KXA is due on Sat 16 Jan. Call Riverside Motors on 01632 960123 to book it in.\n\nTo stop these reminders, just reply to this email.\n\nRiverside Motors'
  );
});

test('renderEmail always says how to stop the reminders', () => {
  const email = E.renderEmail('MOT due {date}.', base, garage, 7);
  assert.equal(email.body, 'MOT due Sat 16 Jan.\n\nTo stop these reminders, just reply to this email.');
});

test('parseCustomerList reads five columns: name, phone, email, registration, due date', () => {
  const out = E.parseCustomerList('Name,Phone,Email,Reg,MOT due\nPriya Shah,07700 900123,priya@example.com,mt21 kxa,16/01/2027\n"Okafor, Daniel",,daniel@example.com,AB12CDE,2027-02-01\nBrian Holt,01632 960456,,KP12 WLG,01/03/2027\nIrene Maddox,,,CU16 YBN,01/03/2027\n');
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.rows, [
    { name: 'Priya Shah', mobile: '+447700900123', landline: null, email: 'priya@example.com', reg: 'MT21KXA', mot_due: '2027-01-16' },
    { name: 'Okafor, Daniel', mobile: null, landline: null, email: 'daniel@example.com', reg: 'AB12CDE', mot_due: '2027-02-01' },
    { name: 'Brian Holt', mobile: null, landline: '01632960456', email: null, reg: 'KP12WLG', mot_due: '2027-03-01' },
    { name: 'Irene Maddox', mobile: null, landline: null, email: null, reg: 'CU16YBN', mot_due: '2027-03-01' }
  ]);
});

test('parseCustomerList still reads four columns, where the second is a phone number or an email', () => {
  const out = E.parseCustomerList('Sam Lee\t07700 900111\tYK19 ABC\t01/03/2027\nJo Day\tjo@example.com\tXY12 ZZZ\t01/03/2027');
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.rows.map(r => [r.mobile, r.email]), [['+447700900111', null], [null, 'jo@example.com']]);
});

test('parseCustomerList reports bad rows by line and keeps the good ones', () => {
  const out = E.parseCustomerList('Priya Shah,07700 900123,,MT21 KXA,16/01/2027\nBob,12345,,AB12 CDE,16/01/2027\nAnn,07700 900222,ann@,XY12 ABC,16/01/2027\nCy,07700 900333,,,16/01/2027\nJo,07700 900444,,XY12 ZZZ,next week\n\n');
  assert.equal(out.rows.length, 1);
  assert.deepEqual(out.errors, [
    { line: 2, problem: 'phone number is not a UK number' },
    { line: 3, problem: 'email address is not valid' },
    { line: 4, problem: 'registration is missing or not valid' },
    { line: 5, problem: 'MOT due date is not a date (use DD/MM/YYYY)' }
  ]);
});

test('parseCustomerList reports a row with too few columns and a missing name', () => {
  const out = E.parseCustomerList('just one thing\n,07700 900123,,MT21 KXA,16/01/2027');
  assert.deepEqual(out.errors, [
    { line: 1, problem: 'needs name, phone, email, registration and MOT due date' },
    { line: 2, problem: 'name is missing' }
  ]);
});

test('sampleCustomers gives a spread of invented people, reachable in every way', () => {
  const people = E.sampleCustomers('2026-12-17');
  assert.equal(people.length, 16);
  for (const p of people) {
    if (p.mobile) assert.match(p.mobile, /^\+447700900\d{3}$/, 'reserved drama mobile');
    if (p.landline) assert.match(p.landline, /^01632960\d{3}$/, 'reserved drama landline');
    if (p.email) assert.match(p.email, /@example\.com$/, 'reserved example address');
    assert.ok(E.normaliseReg(p.reg));
  }
  const days = people.map(p => E.daysUntil(p.mot_due, '2026-12-17'));
  assert.ok(days.includes(30) && days.includes(7) && days.some(d => d < 0) && days.some(d => d > 60));
  assert.ok(people.some(p => p.opted_out));
  const reach = people.map(p => E.channelsFor(p, 'both').join('+'));
  for (const kind of ['sms', 'email', 'sms+email', 'call']) assert.ok(reach.includes(kind), kind);
  assert.equal(new Set(people.map(p => p.reg)).size, 16, 'registrations are all different');
});
