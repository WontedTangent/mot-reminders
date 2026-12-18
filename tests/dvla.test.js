import test from 'node:test';
import assert from 'node:assert/strict';
import { dvlaConfig, lookupVehicle, DVLA_LIVE_URL, DVLA_TEST_URL } from '../src/dvla.js';
import { dueForDvlaCheck, addDays } from '../src/engine.js';

const TODAY = '2026-12-18';

// A stand-in for fetch that records what it was asked and answers as told.
function fakeFetch(answer) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
  };
  fn.calls = calls;
  return fn;
}

test('with no key there is no DVLA lookup', () => {
  assert.equal(dvlaConfig({}), null);
});

test('the test key is used against the DVLA test service unless live is switched on', () => {
  assert.deepEqual(dvlaConfig({ DVLA_TEST_KEY: 't', DVLA_API_KEY: 'l' }), { key: 't', url: DVLA_TEST_URL, mode: 'test' });
  assert.deepEqual(dvlaConfig({ DVLA_TEST_KEY: 't', DVLA_API_KEY: 'l', DVLA_MODE: 'test' }), { key: 't', url: DVLA_TEST_URL, mode: 'test' });
});

test('live mode uses the live key against the live service', () => {
  assert.deepEqual(dvlaConfig({ DVLA_TEST_KEY: 't', DVLA_API_KEY: 'l', DVLA_MODE: 'live' }), { key: 'l', url: DVLA_LIVE_URL, mode: 'live' });
});

test('live mode without a live key does not fall back to the test key', () => {
  assert.equal(dvlaConfig({ DVLA_TEST_KEY: 't', DVLA_MODE: 'live' }), null);
});

test('a lookup posts the registration without spaces and sends the key in the header', async () => {
  const f = fakeFetch({ status: 200, body: { registrationNumber: 'AA19MOT', motStatus: 'Valid', motExpiryDate: '2027-11-02', make: 'FORD', colour: 'BLUE' } });
  const result = await lookupVehicle('aa19 mot', { key: 'secret-key', url: DVLA_TEST_URL, mode: 'test' }, f);
  assert.deepEqual(result, { outcome: 'found', motDue: '2027-11-02', motStatus: 'Valid', make: 'FORD', colour: 'BLUE' });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, DVLA_TEST_URL);
  assert.equal(f.calls[0].init.method, 'POST');
  assert.equal(f.calls[0].init.headers['x-api-key'], 'secret-key');
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { registrationNumber: 'AA19MOT' });
});

test('a vehicle DVLA knows but holds no MOT date for is found with no date', async () => {
  const f = fakeFetch({ status: 200, body: { registrationNumber: 'AA19AAA', motStatus: 'No details held by DVLA', make: 'ROVER' } });
  const result = await lookupVehicle('AA19AAA', { key: 'k', url: DVLA_TEST_URL }, f);
  assert.equal(result.outcome, 'found');
  assert.equal(result.motDue, null);
  assert.equal(result.motStatus, 'No details held by DVLA');
});

test('a date DVLA sends in an unexpected form is treated as no date', async () => {
  const f = fakeFetch({ status: 200, body: { motStatus: 'Valid', motExpiryDate: '<1 YEAR FROM NOW>' } });
  assert.equal((await lookupVehicle('AA19PPP', { key: 'k', url: DVLA_TEST_URL }, f)).motDue, null);
});

test('a registration DVLA does not know is not found', async () => {
  const f = fakeFetch({ status: 404, body: { errors: [{ status: '404', title: 'Vehicle Not Found' }] } });
  assert.deepEqual(await lookupVehicle('ER19NFD', { key: 'k', url: DVLA_TEST_URL }, f), { outcome: 'not_found' });
});

test('being told to slow down is reported as busy', async () => {
  const f = fakeFetch({ status: 429, body: { message: 'Too Many Requests' } });
  assert.deepEqual(await lookupVehicle('ER19THR', { key: 'k', url: DVLA_TEST_URL }, f), { outcome: 'busy' });
});

test('DVLA errors, a refused key and a rejected registration are reported as unavailable with the status', async () => {
  for (const status of [400, 403, 500, 503]) {
    const f = fakeFetch({ status, body: {} });
    assert.deepEqual(await lookupVehicle('ER19ERR', { key: 'k', url: DVLA_TEST_URL }, f), { outcome: 'unavailable', status });
  }
});

test('a network failure is reported as unavailable, not thrown', async () => {
  const f = fakeFetch(new Error('connection reset'));
  assert.deepEqual(await lookupVehicle('AA19MOT', { key: 'k', url: DVLA_TEST_URL }, f), { outcome: 'unavailable', status: 0 });
});

test('a registration that cannot be valid is never sent to DVLA', async () => {
  const f = fakeFetch({ status: 200, body: {} });
  assert.deepEqual(await lookupVehicle('!!', { key: 'k', url: DVLA_TEST_URL }, f), { outcome: 'not_found' });
  assert.equal(f.calls.length, 0);
});

// ---------- which cars are worth asking DVLA about tonight ----------

const car = (over = {}) => ({ mot_due: addDays(TODAY, 20), opted_out: 0, dvla_checked: null, ...over });

test('a car about to be reminded is checked first', () => {
  assert.equal(dueForDvlaCheck(car(), TODAY, true), true);
});

test('a car with no reminder tonight and an MOT still to come is left alone', () => {
  assert.equal(dueForDvlaCheck(car(), TODAY, false), false);
});

test('a car already checked today is not checked again', () => {
  assert.equal(dueForDvlaCheck(car({ dvla_checked: TODAY }), TODAY, true), false);
});

test('a customer who asked not to be reminded is not checked', () => {
  assert.equal(dueForDvlaCheck(car({ opted_out: 1 }), TODAY, true), false);
});

test('a car whose MOT has just run out is checked, to pick up its new date', () => {
  assert.equal(dueForDvlaCheck(car({ mot_due: addDays(TODAY, -1) }), TODAY, false), true);
  assert.equal(dueForDvlaCheck(car({ mot_due: addDays(TODAY, -1), dvla_checked: addDays(TODAY, -8) }), TODAY, false), true);
});

test('a run-out car checked in the last week waits until a week has passed', () => {
  const due = addDays(TODAY, -20);
  assert.equal(dueForDvlaCheck(car({ mot_due: due, dvla_checked: addDays(TODAY, -3) }), TODAY, false), false);
  assert.equal(dueForDvlaCheck(car({ mot_due: due, dvla_checked: addDays(TODAY, -7) }), TODAY, false), true);
});

test('a car whose MOT ran out more than 60 days ago is no longer checked', () => {
  assert.equal(dueForDvlaCheck(car({ mot_due: addDays(TODAY, -61) }), TODAY, false), false);
  assert.equal(dueForDvlaCheck(car({ mot_due: addDays(TODAY, -60) }), TODAY, false), true);
});

test('a car whose MOT runs out today is not treated as run out', () => {
  assert.equal(dueForDvlaCheck(car({ mot_due: TODAY }), TODAY, false), false);
});
