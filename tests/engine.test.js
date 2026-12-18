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


test('a full date includes the year', async () => {
  const { fullDate } = await import('../src/engine.js');
  assert.equal(fullDate('2027-12-18'), 'Sat 18 Dec 2027');
});
