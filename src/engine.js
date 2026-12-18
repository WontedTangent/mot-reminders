// MOT Reminders: the rules.
// Pure functions only. Nothing here touches the network or the database.

export const DEFAULT_REMINDER_DAYS = [30, 7];
export const OPT_OUT_LINE = 'Reply STOP to opt out.';
export const DEFAULT_TEMPLATE =
  'Hi {name}, the MOT on your {reg} is due on {date}. Call {garage} on {phone} to book. ' + OPT_OUT_LINE;
export const EMAIL_STOP_LINE = 'To stop these reminders, just reply to this email.';
export const DEFAULT_EMAIL_TEMPLATE =
  'Hi {name},\n\nThe MOT on your {reg} is due on {date}. Call {garage} on {phone} to book it in.\n\n' + EMAIL_STOP_LINE + '\n\n{garage}';
export const EMAIL_SUBJECT = 'MOT reminder for {reg}: due {date}';
// What to do when a customer has both a mobile and an email: 'both', 'sms' or 'email'.
export const DEFAULT_BOTH_RULE = 'both';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- registrations and phone numbers ----------

export function normaliseReg(input) {
  const reg = String(input ?? '').replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9]{1,7}$/.test(reg) ? reg : null;
}

// "MT21KXA" -> "MT21 KXA" for current-style plates; others are left as they are.
export function formatReg(reg) {
  return /^[A-Z]{2}\d{2}[A-Z]{3}$/.test(reg) ? `${reg.slice(0, 4)} ${reg.slice(4)}` : reg;
}

// UK mobiles only, stored as +447xxxxxxxxx.
export function normaliseMobile(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  let rest = null;
  if (/^07\d{9}$/.test(digits)) rest = digits.slice(1);
  else if (/^447\d{9}$/.test(digits)) rest = digits.slice(2);
  return rest ? `+44${rest}` : null;
}

// "+447700900123" -> "07700 900123" for showing to people.
export function formatMobile(mobile) {
  const m = /^\+44(7\d{3})(\d{6})$/.exec(mobile || '');
  return m ? `0${m[1]} ${m[2]}` : mobile;
}

// A phone number as a garage would type it: a mobile (can be texted) or a landline (can be rung).
export function normalisePhone(input) {
  const mobile = normaliseMobile(input);
  if (mobile) return { mobile, landline: null };
  let digits = String(input ?? '').replace(/\D/g, '');
  if (digits.startsWith('44')) digits = '0' + digits.slice(2);
  return /^0[123]\d{8,9}$/.test(digits) ? { mobile: null, landline: digits } : null;
}

export function formatLandline(landline) {
  return landline ? `${landline.slice(0, 5)} ${landline.slice(5)}` : '';
}

export function normaliseEmail(input) {
  const email = String(input ?? '').trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

// ---------- dates (ISO YYYY-MM-DD strings throughout) ----------

function isoFromParts(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

// Accepts 15/01/2027, 5/1/27, 15-01-2027, 15.01.2027 and 2027-01-15.
export function parseDate(input) {
  const text = String(input ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (m) return isoFromParts(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return isoFromParts(year, Number(m[2]), Number(m[1]));
  }
  return null;
}

export function todayInLondon(now = new Date()) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function utc(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function daysUntil(dueIso, todayIso) {
  return Math.round((utc(dueIso) - utc(todayIso)) / DAY_MS);
}

export function addDays(iso, days) {
  return new Date(utc(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

// "2027-01-16" -> "Sat 16 Jan"
export function friendlyDate(iso) {
  const date = new Date(utc(iso));
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

// "Sat 18 Dec 2027": for dates that may be many months away, where the year matters.
export function fullDate(iso) {
  return `${friendlyDate(iso)} ${iso.slice(0, 4)}`;
}

// ---------- where a customer stands ----------

export function statusFor(days, reminderDays = DEFAULT_REMINDER_DAYS) {
  if (days < 0) return 'overdue';
  if (days <= Math.min(...reminderDays)) return 'due-now';
  if (days <= Math.max(...reminderDays)) return 'due-soon';
  return 'ok';
}

// How this customer can be reached: 'sms', 'email', or 'call' (the garage rings them).
export function channelsFor(customer, bothRule = DEFAULT_BOTH_RULE) {
  if (customer.opted_out) return [];
  const hasMobile = Boolean(customer.mobile);
  const hasEmail = Boolean(customer.email);
  if (hasMobile && hasEmail) {
    if (bothRule === 'sms') return ['sms'];
    if (bothRule === 'email') return ['email'];
    return ['sms', 'email'];
  }
  if (hasMobile) return ['sms'];
  if (hasEmail) return ['email'];
  return ['call'];
}

// Which reminders, if any, this customer should get today.
// `sent` is what has already been queued for them: [{ stage, mot_due, channel }].
export function pickReminders(customer, todayIso, reminderDays = DEFAULT_REMINDER_DAYS, sent = [], bothRule = DEFAULT_BOTH_RULE) {
  const channels = channelsFor(customer, bothRule);
  if (channels.length === 0) return [];
  const days = daysUntil(customer.mot_due, todayIso);
  if (days < 0) return [];
  // The nearest stage that has been reached: someone added 5 days before gets the 7-day reminder only.
  const stage = [...reminderDays].sort((a, b) => a - b).find(s => days <= s);
  if (stage === undefined) return [];
  return channels
    .filter(channel => !sent.some(m => m.stage === stage && m.mot_due === customer.mot_due && m.channel === channel))
    .map(channel => ({ stage, days, channel }));
}

// ---------- wording ----------

function fillIn(template, customer, garage, days) {
  const firstName = String(customer.name || '').trim().split(/\s+/)[0] || 'there';
  const values = {
    name: firstName,
    reg: formatReg(customer.reg),
    date: friendlyDate(customer.mot_due),
    garage: garage.name,
    phone: garage.phone,
    days: String(days)
  };
  return String(template).replace(/\{(\w+)\}/g, (whole, key) => (key in values ? values[key] : whole));
}

// Is this car worth asking DVLA about tonight? Lookups are limited, so only two kinds are:
// a car about to be reminded (so nobody is reminded about an MOT already done), and a car whose
// MOT ran out in the last 60 days (to pick up its new date once it has passed), at most weekly.
export const DVLA_RUN_OUT_DAYS = 60;
export const DVLA_RECHECK_DAYS = 7;
export function dueForDvlaCheck(customer, todayIso, hasReminderTonight) {
  if (customer.opted_out) return false;
  if (customer.dvla_checked === todayIso) return false;
  if (hasReminderTonight) return true;
  const days = daysUntil(customer.mot_due, todayIso);
  if (days >= 0 || days < -DVLA_RUN_OUT_DAYS) return false;
  if (!customer.dvla_checked || customer.dvla_checked <= customer.mot_due) return true;
  return daysUntil(todayIso, customer.dvla_checked) >= DVLA_RECHECK_DAYS;
}

export function renderMessage(template, customer, garage, days) {
  let text = fillIn(template || DEFAULT_TEMPLATE, customer, garage, days);
  text = text.replace(/\s+/g, ' ').trim();
  // The opt-out line is not optional, whatever the garage writes.
  if (!/reply stop/i.test(text)) text = `${text} ${OPT_OUT_LINE}`;
  return text;
}

// An email keeps its line breaks, and always says how to stop the reminders.
export function renderEmail(template, customer, garage, days) {
  let body = fillIn(template || DEFAULT_EMAIL_TEMPLATE, customer, garage, days)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!/stop/i.test(body)) body = `${body}\n\n${EMAIL_STOP_LINE}`;
  return { subject: fillIn(EMAIL_SUBJECT, customer, garage, days), body };
}

const GSM_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
);
const GSM_EXTENDED = new Set('^{}\\[~]|€');

// How many texts a message is charged as.
export function smsParts(text) {
  let gsmLength = 0;
  let plain = true;
  for (const ch of text) {
    if (GSM_BASIC.has(ch)) gsmLength += 1;
    else if (GSM_EXTENDED.has(ch)) gsmLength += 2;
    else { plain = false; break; }
  }
  if (plain) return gsmLength <= 160 ? 1 : Math.ceil(gsmLength / 153);
  const units = text.length; // UTF-16 code units, which is what SMS counts
  return units <= 70 ? 1 : Math.ceil(units / 67);
}

// ---------- the weekly summary for the garage ----------

// A short plain-text email telling the garage what was done for them in the last 7 days
// and who they need to ring. `data` holds raw rows: messages (texts and emails),
// calls (the call list) and customers.
export function weeklySummary(garage, data, todayIso, options = {}) {
  const testMode = options.testMode !== false;
  const link = options.link || '';
  const weekStart = addDays(todayIso, -6);

  // One line per customer per reminder, even if they got a text and an email.
  const reminders = new Map();
  for (const m of data.messages || []) {
    if (m.run_date < weekStart || m.run_date > todayIso) continue;
    const key = [m.to_name, m.reg, m.mot_due, m.stage].join('|');
    if (!reminders.has(key)) reminders.set(key, { ...m, channels: [] });
    reminders.get(key).channels.push(m.channel);
  }
  const reminderLines = [...reminders.values()]
    .sort((a, b) => (a.to_name < b.to_name ? -1 : a.to_name > b.to_name ? 1 : 0))
    .map(r => {
      const how = r.channels.includes('sms') && r.channels.includes('email') ? 'text and email' : r.channels.includes('email') ? 'email' : 'text';
      return `- ${r.to_name}, ${formatReg(r.reg)}, MOT due ${friendlyDate(r.mot_due)} (${how})`;
    });

  const toRing = (data.calls || []).filter(c => c.status === 'to_call');
  const ringLines = toRing.map(
    c => `- ${c.to_name}, ${formatReg(c.reg)}, MOT due ${friendlyDate(c.mot_due)}, ${c.to_address ? formatLandline(c.to_address) : 'no number on file'}`
  );

  const dueSoon = (data.customers || []).filter(c => {
    const days = daysUntil(c.mot_due, todayIso);
    return days >= 0 && days <= 7;
  }).length;

  const verb = testMode ? 'prepared' : 'sent';
  const ringText = `${toRing.length} ${toRing.length === 1 ? 'customer' : 'customers'} to ring`;
  const quiet = reminderLines.length === 0 && toRing.length === 0;
  const subject = quiet
    ? `MOT reminders for ${garage.name}: nothing needed this week`
    : `MOT reminders for ${garage.name}: ${reminderLines.length} ${verb}, ${ringText}`;

  const parts = ['Hello,', `Here is what MOT Reminders did for ${garage.name} in the last 7 days.`];
  if (quiet) {
    parts.push('No reminders were needed this week, and there is nobody to ring.');
  } else {
    const heading = testMode ? 'REMINDERS PREPARED (test mode, not sent to customers)' : 'REMINDERS SENT';
    parts.push([`${heading}: ${reminderLines.length}`, ...reminderLines].join('\n'));
    if (toRing.length) {
      parts.push(
        [
          toRing.length === 1 ? 'PLEASE RING THIS CUSTOMER' : `PLEASE RING THESE ${toRing.length} CUSTOMERS`,
          'We have no mobile number or email for them, so we could not send a reminder.',
          ...ringLines
        ].join('\n')
      );
    }
  }
  parts.push(`MOTs due in the next 7 days: ${dueSoon}`);
  parts.push(`You do not need to do anything else. To see the full list or add a customer, go to ${link}`);
  parts.push('MOT Reminders by PurePC');
  return { subject, body: parts.join('\n\n') };
}

// ---------- pasted customer lists ----------

function splitRow(line) {
  const delimiter = line.includes('\t') ? '\t' : ',';
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { cells.push(cell); cell = ''; }
    else cell += ch;
  }
  cells.push(cell);
  return cells.map(c => c.trim());
}

// Five columns: name, phone, email, registration, MOT due date. Phone and email may be empty.
// Four columns also work: name, phone or email, registration, due date. A heading line is skipped.
export function parseCustomerList(text) {
  const rows = [];
  const errors = [];
  const lines = String(text ?? '').split(/\r?\n/);
  let seenData = false;

  lines.forEach((line, index) => {
    if (!line.trim()) return;
    const cells = splitRow(line);
    const lineNumber = index + 1;

    const second = cells[1] || '';
    if (!seenData && /name/i.test(cells[0] || '') && !normalisePhone(second) && !second.includes('@')) {
      seenData = true; // a heading line
      return;
    }
    seenData = true;

    if (cells.length < 4) {
      errors.push({ line: lineNumber, problem: 'needs name, phone, email, registration and MOT due date' });
      return;
    }
    let name, phoneRaw, emailRaw, regRaw, dueRaw;
    if (cells.length >= 5) {
      [name, phoneRaw, emailRaw, regRaw, dueRaw] = cells;
    } else {
      [name, phoneRaw, regRaw, dueRaw] = cells;
      emailRaw = '';
      if (phoneRaw.includes('@')) { emailRaw = phoneRaw; phoneRaw = ''; }
    }
    const phone = phoneRaw ? normalisePhone(phoneRaw) : { mobile: null, landline: null };
    const email = emailRaw ? normaliseEmail(emailRaw) : null;
    const reg = normaliseReg(regRaw);
    const motDue = parseDate(dueRaw);

    if (!name) errors.push({ line: lineNumber, problem: 'name is missing' });
    else if (!phone) errors.push({ line: lineNumber, problem: 'phone number is not a UK number' });
    else if (emailRaw && !email) errors.push({ line: lineNumber, problem: 'email address is not valid' });
    else if (!reg) errors.push({ line: lineNumber, problem: 'registration is missing or not valid' });
    else if (!motDue) errors.push({ line: lineNumber, problem: 'MOT due date is not a date (use DD/MM/YYYY)' });
    else rows.push({ name: name.slice(0, 80), mobile: phone.mobile, landline: phone.landline, email, reg, mot_due: motDue });
  });

  return { rows, errors };
}

// ---------- demo data ----------

// Invented people. The mobile numbers are in the range Ofcom reserves for TV and
// radio drama (07700 900000 to 900999) and the landlines in 01632 960000 to 960999,
// so they can never reach a real phone. The email addresses use example.com,
// which is reserved for examples and cannot receive mail.
export function sampleCustomers(todayIso) {
  const people = [
    // name, mobile ending, landline ending, email, registration, days until due, opted out
    ['Priya Shah', '900123', null, null, 'MT21KXA', 30],
    ['Daniel Okafor', '900456', null, null, 'YK19RBD', 7],
    ['Megan Hughes', '900218', null, null, 'DN68LPF', 3],
    ['Tom Whitaker', '900377', null, null, 'PJ15VHC', 14],
    ['Aisha Rahman', '900542', null, null, 'WA70GNE', 21],
    ['Callum Reid', '900605', null, null, 'SK17TZM', -5],
    ['Sophie Brennan', '900731', null, null, 'BX22OKU', -20],
    ['Marek Nowak', '900804', null, null, 'FL66AWR', 45],
    ['Helen Cartwright', '900919', null, null, 'MW19JDY', 90],
    ['Jamal Edwards', '900062', null, null, 'LC23UEH', 180],
    ['Lucy Fairhurst', '900288', null, null, 'RV14CSO', 250],
    ['Owen Pritchard', '900490', null, null, 'GD20XNB', 28, true],
    ['Rachel Okonkwo', null, null, 'rachel.okonkwo@example.com', 'HN18FKD', 7],
    ['Dev Patel', '900615', null, 'dev.patel@example.com', 'EA69MZT', 30],
    ['Brian Holt', null, '960456', null, 'KP12WLG', 6],
    ['Irene Maddox', null, null, null, 'CU16YBN', 25]
  ];
  return people.map(([name, mobileTail, landlineTail, email, reg, offset, optedOut]) => ({
    name,
    mobile: mobileTail ? `+447700${mobileTail}` : null,
    landline: landlineTail ? `01632${landlineTail}` : null,
    email,
    reg,
    mot_due: addDays(todayIso, offset),
    opted_out: optedOut ? 1 : 0
  }));
}
