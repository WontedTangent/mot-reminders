import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

const garage = { name: 'Riverside Motors', phone: '01632 960123' };
const TODAY = '2026-12-21'; // a Monday

const messages = [
  { channel: 'sms', to_name: 'Daniel Okafor', reg: 'YK19RBD', mot_due: '2026-12-24', stage: 7, run_date: '2026-12-17' },
  { channel: 'sms', to_name: 'Dev Patel', reg: 'EA69MZT', mot_due: '2027-01-16', stage: 30, run_date: '2026-12-17' },
  { channel: 'email', to_name: 'Dev Patel', reg: 'EA69MZT', mot_due: '2027-01-16', stage: 30, run_date: '2026-12-17' },
  { channel: 'email', to_name: 'Rachel Okonkwo', reg: 'HN18FKD', mot_due: '2026-12-24', stage: 7, run_date: '2026-12-15' },
  { channel: 'sms', to_name: 'Old News', reg: 'AA11AAA', mot_due: '2026-12-20', stage: 7, run_date: '2026-12-13' }
];
const calls = [
  { to_name: 'Brian Holt', reg: 'KP12WLG', mot_due: '2026-12-23', to_address: '01632960456', status: 'to_call' },
  { to_name: 'Irene Maddox', reg: 'CU16YBN', mot_due: '2027-01-11', to_address: '', status: 'to_call' },
  { to_name: 'Done Already', reg: 'BB11BBB', mot_due: '2026-12-22', to_address: '', status: 'called' }
];
const customers = [{ mot_due: '2026-12-23' }, { mot_due: '2026-12-28' }, { mot_due: '2026-12-29' }, { mot_due: '2026-12-20' }];

test('weeklySummary lists the last 7 days of reminders, one line per customer', () => {
  const s = E.weeklySummary(garage, { messages, calls, customers }, TODAY, { testMode: false, link: 'https://mot.example' });
  assert.equal(s.subject, 'MOT reminders for Riverside Motors: 3 sent, 2 customers to ring');
  assert.match(s.body, /REMINDERS SENT: 3\n- Daniel Okafor, YK19 RBD, MOT due Thu 24 Dec \(text\)\n- Dev Patel, EA69 MZT, MOT due Sat 16 Jan \(text and email\)\n- Rachel Okonkwo, HN18 FKD, MOT due Thu 24 Dec \(email\)\n/);
  assert.equal(s.body.includes('Old News'), false, 'older than 7 days');
});

test('weeklySummary lists the customers still to ring, with a number when there is one', () => {
  const s = E.weeklySummary(garage, { messages, calls, customers }, TODAY, { testMode: false, link: 'https://mot.example' });
  assert.match(s.body, /PLEASE RING THESE 2 CUSTOMERS\nWe have no mobile number or email for them, so we could not send a reminder\.\n- Brian Holt, KP12 WLG, MOT due Wed 23 Dec, 01632 960456\n- Irene Maddox, CU16 YBN, MOT due Mon 11 Jan, no number on file\n/);
  assert.equal(s.body.includes('Done Already'), false);
});

test('weeklySummary counts the MOTs due in the next 7 days and ends with the link', () => {
  const s = E.weeklySummary(garage, { messages, calls, customers }, TODAY, { testMode: false, link: 'https://mot.example' });
  assert.match(s.body, /MOTs due in the next 7 days: 2\n/);
  assert.match(s.body, /^Hello,\n\nHere is what MOT Reminders did for Riverside Motors in the last 7 days\.\n/);
  assert.match(s.body, /You do not need to do anything else\. To see the full list or add a customer, go to https:\/\/mot\.example\n\nMOT Reminders by PurePC$/);
});

test('weeklySummary says so plainly in test mode', () => {
  const s = E.weeklySummary(garage, { messages, calls, customers }, TODAY, { testMode: true, link: 'https://mot.example' });
  assert.match(s.body, /REMINDERS PREPARED \(test mode, not sent to customers\): 3\n/);
  assert.equal(s.subject, 'MOT reminders for Riverside Motors: 3 prepared, 2 customers to ring');
});

test('weeklySummary with a quiet week says nothing was needed', () => {
  const s = E.weeklySummary(garage, { messages: [], calls: [], customers: [] }, TODAY, { testMode: false, link: 'https://mot.example' });
  assert.equal(s.subject, 'MOT reminders for Riverside Motors: nothing needed this week');
  assert.match(s.body, /No reminders were needed this week, and there is nobody to ring\.\n/);
  assert.equal(s.body.includes('PLEASE RING'), false);
});

test('weeklySummary uses "1 customer" for one', () => {
  const s = E.weeklySummary(garage, { messages: [], calls: [calls[0]], customers: [] }, TODAY, { testMode: false, link: 'https://mot.example' });
  assert.match(s.body, /PLEASE RING THIS CUSTOMER\n/);
  assert.equal(s.subject, 'MOT reminders for Riverside Motors: 0 sent, 1 customer to ring');
});
