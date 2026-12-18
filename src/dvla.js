// MOT Reminders: asking DVLA for a vehicle's MOT date (the Vehicle Enquiry Service).
// The key never leaves the Worker: it is read from a Cloudflare secret and sent only to DVLA.
import { normaliseReg, parseDate } from './engine.js';

export const DVLA_LIVE_URL = 'https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles';
export const DVLA_TEST_URL = 'https://uat.driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles';
const TIMEOUT_MS = 8000;

// Which DVLA service to use. The test service is the default; DVLA_MODE = "live" switches to the real one.
// Live mode without a live key means no lookups at all, never a quiet fall back to the test key.
export function dvlaConfig(env) {
  const mode = env.DVLA_MODE === 'live' ? 'live' : 'test';
  const key = mode === 'live' ? env.DVLA_API_KEY : env.DVLA_TEST_KEY;
  if (!key) return null;
  return { key, url: mode === 'live' ? DVLA_LIVE_URL : DVLA_TEST_URL, mode };
}

// Never throws. The answer is one of:
//   { outcome: 'found', motDue, motStatus, make, colour }   motDue is null when DVLA holds no date
//   { outcome: 'not_found' }                                DVLA does not know the registration
//   { outcome: 'busy' }                                     DVLA asked us to slow down
//   { outcome: 'unavailable', status }                      anything else (status 0: could not connect)
export async function lookupVehicle(reg, config, fetchFn = globalThis.fetch) {
  const registrationNumber = normaliseReg(reg);
  if (!registrationNumber) return { outcome: 'not_found' };
  let response;
  try {
    response = await fetchFn(config.url, {
      method: 'POST',
      headers: { 'x-api-key': config.key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ registrationNumber }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    return { outcome: 'unavailable', status: 0 };
  }
  if (response.status === 404) return { outcome: 'not_found' };
  if (response.status === 429) return { outcome: 'busy' };
  if (response.status !== 200) return { outcome: 'unavailable', status: response.status };
  let vehicle;
  try {
    vehicle = await response.json();
  } catch (error) {
    return { outcome: 'unavailable', status: 200 };
  }
  const raw = typeof vehicle.motExpiryDate === 'string' ? vehicle.motExpiryDate : '';
  return {
    outcome: 'found',
    motDue: /^\d{4}-\d{2}-\d{2}$/.test(raw) ? parseDate(raw) : null,
    motStatus: typeof vehicle.motStatus === 'string' ? vehicle.motStatus : null,
    make: typeof vehicle.make === 'string' ? vehicle.make : null,
    colour: typeof vehicle.colour === 'string' ? vehicle.colour : null
  };
}
