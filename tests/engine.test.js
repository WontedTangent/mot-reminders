import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

test('normaliseReg tidies spacing and case', () => {
  assert.equal(E.normaliseReg(' mt21 kxa '), 'MT21KXA');
  assert.equal(E.normaliseReg('a1'), 'A1');
});

test('normaliseReg rejects things that cannot be a registration', () => {
  assert.equal(E.normaliseReg(''), null);
  assert.equal(E.normaliseReg('TOOLONGREG1'), null);
  assert.equal(E.normaliseReg('AB!2 CDE'), null);
});

test('formatReg puts the gap back for current-style plates', () => {
  assert.equal(E.formatReg('MT21KXA'), 'MT21 KXA');
  assert.equal(E.formatReg('A1'), 'A1');
});

test('normaliseMobile accepts UK mobiles in the usual forms', () => {
  assert.equal(E.normaliseMobile('07700 900123'), '+447700900123');
  assert.equal(E.normaliseMobile('+44 7700 900123'), '+447700900123');
  assert.equal(E.normaliseMobile('447700900123'), '+447700900123');
  assert.equal(E.normaliseMobile('(07700) 900-123'), '+447700900123');
});

test('normaliseMobile rejects landlines, short numbers and junk', () => {
  assert.equal(E.normaliseMobile('01632 960123'), null);
  assert.equal(E.normaliseMobile('07700 9001'), null);
  assert.equal(E.normaliseMobile('hello'), null);
});

test('parseDate reads UK and ISO dates and rejects impossible ones', () => {
  assert.equal(E.parseDate('15/01/2027'), '2027-01-15');
  assert.equal(E.parseDate('5/1/27'), '2027-01-05');
  assert.equal(E.parseDate('2027-01-15'), '2027-01-15');
  assert.equal(E.parseDate('31/02/2027'), null);
  assert.equal(E.parseDate('soon'), null);
});

test('todayInLondon uses the UK date, not UTC', () => {
  // 23:30 UTC on 30 June is already 1 July in the UK (BST).
  assert.equal(E.todayInLondon(new Date('2026-06-30T23:30:00Z')), '2026-07-01');
  assert.equal(E.todayInLondon(new Date('2026-12-17T18:52:00Z')), '2026-12-17');
});

test('daysUntil counts whole days, across a clock change', () => {
  assert.equal(E.daysUntil('2027-01-16', '2026-12-17'), 30);
  assert.equal(E.daysUntil('2026-12-17', '2026-12-17'), 0);
  assert.equal(E.daysUntil('2026-12-10', '2026-12-17'), -7);
  assert.equal(E.daysUntil('2027-04-01', '2027-03-25'), 7);
});

test('addDays moves a date forwards and backwards', () => {
  assert.equal(E.addDays('2026-12-17', 30), '2027-01-16');
  assert.equal(E.addDays('2027-03-01', -1), '2027-02-28');
});

test('statusFor describes where a customer is', () => {
  assert.equal(E.statusFor(45, [30, 7]), 'ok');
  assert.equal(E.statusFor(30, [30, 7]), 'due-soon');
  assert.equal(E.statusFor(7, [30, 7]), 'due-now');
  assert.equal(E.statusFor(0, [30, 7]), 'due-now');
  assert.equal(E.statusFor(-1, [30, 7]), 'overdue');
});

const customer = { id: 1, name: 'Priya Shah', mobile: '+447700900123', reg: 'MT21KXA', mot_due: '2027-01-16', opted_out: 0 };

test('pickReminder: nothing while the MOT is further away than the first reminder', () => {
  assert.equal(E.pickReminder(customer, '2026-12-16', [30, 7], []), null);
});

test('pickReminder: the 30-day reminder on the day it falls due', () => {
  assert.deepEqual(E.pickReminder(customer, '2026-12-17', [30, 7], []), { stage: 30, days: 30 });
});

test('pickReminder: not sent twice for the same MOT', () => {
  const sent = [{ stage: 30, mot_due: '2027-01-16' }];
  assert.equal(E.pickReminder(customer, '2026-12-18', [30, 7], sent), null);
});

test('pickReminder: then the 7-day reminder', () => {
  const sent = [{ stage: 30, mot_due: '2027-01-16' }];
  assert.deepEqual(E.pickReminder(customer, '2027-01-09', [30, 7], sent), { stage: 7, days: 7 });
});

test('pickReminder: a customer added late gets only the nearest reminder', () => {
  assert.deepEqual(E.pickReminder(customer, '2027-01-11', [30, 7], []), { stage: 7, days: 5 });
  const sent = [{ stage: 7, mot_due: '2027-01-16' }];
  assert.equal(E.pickReminder(customer, '2027-01-12', [30, 7], sent), null);
});

test('pickReminder: nothing once the due date has passed, or for someone who opted out', () => {
  assert.equal(E.pickReminder(customer, '2027-01-17', [30, 7], []), null);
  assert.equal(E.pickReminder({ ...customer, opted_out: 1 }, '2026-12-17', [30, 7], []), null);
});

test('pickReminder: reminders start again when the due date moves on a year', () => {
  const sent = [{ stage: 30, mot_due: '2027-01-16' }, { stage: 7, mot_due: '2027-01-16' }];
  const nextYear = { ...customer, mot_due: '2028-01-16' };
  assert.deepEqual(E.pickReminder(nextYear, '2027-12-17', [30, 7], sent), { stage: 30, days: 30 });
});

test('pickReminder: on the due date itself the last reminder can still go', () => {
  assert.deepEqual(E.pickReminder(customer, '2027-01-16', [30, 7], []), { stage: 7, days: 0 });
});

const garage = { name: 'Riverside Motors', phone: '01632 960123' };

test('renderMessage fills in the customer, car, date and garage', () => {
  const text = E.renderMessage(E.DEFAULT_TEMPLATE, customer, garage, 30);
  assert.equal(
    text,
    'Hi Priya, the MOT on your MT21 KXA is due on Sat 16 Jan. Call Riverside Motors on 01632 960123 to book. Reply STOP to opt out.'
  );
});

test('renderMessage always carries the opt-out line, even if the wording is changed', () => {
  const text = E.renderMessage('MOT due {date} for {reg}. {garage}', customer, garage, 7);
  assert.equal(text, 'MOT due Sat 16 Jan for MT21 KXA. Riverside Motors Reply STOP to opt out.');
});

test('renderMessage supports {days} and copes with a one-word name', () => {
  const text = E.renderMessage('{name}: {days} days left. Reply STOP to opt out.', { ...customer, name: 'Sam' }, garage, 5);
  assert.equal(text, 'Sam: 5 days left. Reply STOP to opt out.');
});

test('smsParts counts how many texts a message takes', () => {
  assert.equal(E.smsParts('a'.repeat(160)), 1);
  assert.equal(E.smsParts('a'.repeat(161)), 2);
  assert.equal(E.smsParts('a'.repeat(307)), 3);
  assert.equal(E.smsParts('Fiancée £5 – ok'), 1);
  assert.equal(E.smsParts('😀' + 'a'.repeat(70)), 2);
});

test('parseCustomerList reads pasted rows, with or without a heading line', () => {
  const out = E.parseCustomerList('Name,Mobile,Reg,MOT due\nPriya Shah,07700 900123,mt21 kxa,16/01/2027\n"Okafor, Daniel",07700900456,AB12CDE,2027-02-01\n');
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.rows, [
    { name: 'Priya Shah', mobile: '+447700900123', reg: 'MT21KXA', mot_due: '2027-01-16' },
    { name: 'Okafor, Daniel', mobile: '+447700900456', reg: 'AB12CDE', mot_due: '2027-02-01' }
  ]);
});

test('parseCustomerList accepts tabs (pasted from a spreadsheet)', () => {
  const out = E.parseCustomerList('Sam Lee\t07700 900111\tYK19 ABC\t01/03/2027');
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].reg, 'YK19ABC');
});

test('parseCustomerList reports bad rows by line and keeps the good ones', () => {
  const out = E.parseCustomerList('Priya Shah,07700 900123,MT21 KXA,16/01/2027\nBob,01632 960111,AB12 CDE,16/01/2027\nAnn,07700 900222,,16/01/2027\nJo,07700 900333,XY12 ZZZ,next week\n\n');
  assert.equal(out.rows.length, 1);
  assert.deepEqual(out.errors, [
    { line: 2, problem: 'mobile number is not a UK mobile' },
    { line: 3, problem: 'registration is missing or not valid' },
    { line: 4, problem: 'MOT due date is not a date (use DD/MM/YYYY)' }
  ]);
});

test('parseCustomerList reports a row with too few columns and a missing name', () => {
  const out = E.parseCustomerList('just one thing\n,07700 900123,MT21 KXA,16/01/2027');
  assert.deepEqual(out.errors, [
    { line: 1, problem: 'needs four columns: name, mobile, registration, MOT due date' },
    { line: 2, problem: 'name is missing' }
  ]);
});

test('sampleCustomers gives a spread of invented people around today', () => {
  const people = E.sampleCustomers('2026-12-17');
  assert.ok(people.length >= 10);
  for (const p of people) {
    assert.match(p.mobile, /^\+447700900\d{3}$/, 'reserved drama number');
    assert.ok(E.normaliseReg(p.reg));
    assert.ok(E.parseDate(p.mot_due));
  }
  const days = people.map(p => E.daysUntil(p.mot_due, '2026-12-17'));
  assert.ok(days.includes(30) && days.includes(7), 'someone due at each reminder point');
  assert.ok(days.some(d => d < 0), 'someone overdue');
  assert.ok(days.some(d => d > 60), 'someone a long way off');
  assert.ok(people.some(p => p.opted_out), 'someone opted out');
});
