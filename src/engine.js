// MOT Reminders: the rules.
// Pure functions only. Nothing here touches the network or the database.

export const DEFAULT_REMINDER_DAYS = [30, 7];
export const OPT_OUT_LINE = 'Reply STOP to opt out.';
export const DEFAULT_TEMPLATE =
  'Hi {name}, the MOT on your {reg} is due on {date}. Call {garage} on {phone} to book. ' + OPT_OUT_LINE;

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

// ---------- where a customer stands ----------

export function statusFor(days, reminderDays = DEFAULT_REMINDER_DAYS) {
  if (days < 0) return 'overdue';
  if (days <= Math.min(...reminderDays)) return 'due-now';
  if (days <= Math.max(...reminderDays)) return 'due-soon';
  return 'ok';
}

// Which reminder, if any, this customer should get today.
// `sent` is the list of reminders already queued for them: [{ stage, mot_due }].
export function pickReminder(customer, todayIso, reminderDays = DEFAULT_REMINDER_DAYS, sent = []) {
  if (customer.opted_out) return null;
  const days = daysUntil(customer.mot_due, todayIso);
  if (days < 0) return null;
  // The nearest stage that has been reached: someone added 5 days before gets the 7-day text only.
  const stage = [...reminderDays].sort((a, b) => a - b).find(s => days <= s);
  if (stage === undefined) return null;
  const already = sent.some(m => m.stage === stage && m.mot_due === customer.mot_due);
  return already ? null : { stage, days };
}

// ---------- wording ----------

export function renderMessage(template, customer, garage, days) {
  const firstName = String(customer.name || '').trim().split(/\s+/)[0] || 'there';
  const values = {
    name: firstName,
    reg: formatReg(customer.reg),
    date: friendlyDate(customer.mot_due),
    garage: garage.name,
    phone: garage.phone,
    days: String(days)
  };
  let text = String(template || DEFAULT_TEMPLATE).replace(/\{(\w+)\}/g, (whole, key) => (key in values ? values[key] : whole));
  text = text.replace(/\s+/g, ' ').trim();
  // The opt-out line is not optional, whatever the garage writes.
  if (!/reply stop/i.test(text)) text = `${text} ${OPT_OUT_LINE}`;
  return text;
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

// Four columns: name, mobile, registration, MOT due date. A heading line is skipped.
export function parseCustomerList(text) {
  const rows = [];
  const errors = [];
  const lines = String(text ?? '').split(/\r?\n/);
  let seenData = false;

  lines.forEach((line, index) => {
    if (!line.trim()) return;
    const cells = splitRow(line);
    const lineNumber = index + 1;

    if (!seenData && /name/i.test(cells[0] || '') && !normaliseMobile(cells[1])) {
      seenData = true; // a heading line
      return;
    }
    seenData = true;

    if (cells.length < 4) {
      errors.push({ line: lineNumber, problem: 'needs four columns: name, mobile, registration, MOT due date' });
      return;
    }
    const [name, mobileRaw, regRaw, dueRaw] = cells;
    const mobile = normaliseMobile(mobileRaw);
    const reg = normaliseReg(regRaw);
    const motDue = parseDate(dueRaw);

    if (!name) errors.push({ line: lineNumber, problem: 'name is missing' });
    else if (!mobile) errors.push({ line: lineNumber, problem: 'mobile number is not a UK mobile' });
    else if (!reg) errors.push({ line: lineNumber, problem: 'registration is missing or not valid' });
    else if (!motDue) errors.push({ line: lineNumber, problem: 'MOT due date is not a date (use DD/MM/YYYY)' });
    else rows.push({ name: name.slice(0, 80), mobile, reg, mot_due: motDue });
  });

  return { rows, errors };
}

// ---------- demo data ----------

// Invented people. The mobile numbers are in the range Ofcom reserves for TV and
// radio drama (07700 900000 to 900999), so they can never reach a real phone.
export function sampleCustomers(todayIso) {
  const people = [
    ['Priya Shah', '900123', 'MT21KXA', 30],
    ['Daniel Okafor', '900456', 'YK19RBD', 7],
    ['Megan Hughes', '900218', 'DN68LPF', 3],
    ['Tom Whitaker', '900377', 'PJ15VHC', 14],
    ['Aisha Rahman', '900542', 'WA70GNE', 21],
    ['Callum Reid', '900605', 'SK17TZM', -5],
    ['Sophie Brennan', '900731', 'BX22OKU', -20],
    ['Marek Nowak', '900804', 'FL66AWR', 45],
    ['Helen Cartwright', '900919', 'MW19JDY', 90],
    ['Jamal Edwards', '900062', 'LC23UEH', 180],
    ['Lucy Fairhurst', '900288', 'RV14CSO', 250],
    ['Owen Pritchard', '900490', 'GD20XNB', 28, true]
  ];
  return people.map(([name, tail, reg, offset, optedOut]) => ({
    name,
    mobile: `+447700${tail}`,
    reg,
    mot_due: addDays(todayIso, offset),
    opted_out: optedOut ? 1 : 0
  }));
}
