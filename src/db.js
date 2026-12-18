// MOT Reminders: storage. Works with Cloudflare D1 (and the stand-in used in tests).
import { DEFAULT_REMINDER_DAYS, DEFAULT_TEMPLATE, DEFAULT_EMAIL_TEMPLATE, DEFAULT_BOTH_RULE, sampleCustomers } from './engine.js';

export const DEMO_GARAGE = { name: 'Riverside Motors', phone: '01632 960123' };

const SCHEMA_VERSION = 4;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS garages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     phone TEXT NOT NULL,
     reminder_days TEXT NOT NULL,
     template TEXT NOT NULL,
     email_template TEXT NOT NULL,
     both_rule TEXT NOT NULL DEFAULT 'both',
     contact_email TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // A customer may have a mobile (texts), an email, a landline (for the call list), or none of them.
  `CREATE TABLE IF NOT EXISTS customers (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     garage_id INTEGER NOT NULL REFERENCES garages(id),
     name TEXT NOT NULL,
     mobile TEXT,
     landline TEXT,
     email TEXT,
     reg TEXT NOT NULL,
     mot_due TEXT NOT NULL,
     opted_out INTEGER NOT NULL DEFAULT 0,
     dvla_checked TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // One row per car per garage: adding the same registration again updates it.
  `CREATE UNIQUE INDEX IF NOT EXISTS customers_garage_reg ON customers (garage_id, reg)`,
  // Everything the check produces: texts and emails (channel 'sms' / 'email') and
  // call-list entries (channel 'call', status 'to_call' then 'called').
  `CREATE TABLE IF NOT EXISTS messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     garage_id INTEGER NOT NULL REFERENCES garages(id),
     customer_id INTEGER NOT NULL REFERENCES customers(id),
     channel TEXT NOT NULL,
     stage INTEGER NOT NULL,
     mot_due TEXT NOT NULL,
     to_name TEXT NOT NULL,
     to_address TEXT NOT NULL,
     reg TEXT NOT NULL,
     subject TEXT,
     body TEXT NOT NULL,
     parts INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL,
     run_date TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // The guarantee behind "never the same reminder twice for the same MOT".
  `CREATE UNIQUE INDEX IF NOT EXISTS messages_once ON messages (customer_id, stage, mot_due, channel)`
];

export async function ensureSchema(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first();
  const version = row ? Number(row.value) : 0;
  if (version >= SCHEMA_VERSION) return;
  if (version < 2) {
    // Versions before 2 only ever held the invented demo data, so the tables are rebuilt.
    // From version 2 on, real data may exist: changes must migrate it, never drop it.
    await db.batch(['messages', 'customers', 'garages'].map(table => db.prepare(`DROP TABLE IF EXISTS ${table}`)));
    await db.batch(TABLES.map(sql => db.prepare(sql)));
  } else {
    // Version 3 adds the garage's own email address, for the weekly summary.
    if (version === 2) await db.prepare('ALTER TABLE garages ADD COLUMN contact_email TEXT').run();
    // Version 4 adds the day each car was last checked with DVLA.
    await db.prepare('ALTER TABLE customers ADD COLUMN dvla_checked TEXT').run();
  }
  await db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").bind(String(SCHEMA_VERSION)).run();
}

export async function firstGarage(db) {
  return db.prepare('SELECT * FROM garages ORDER BY id LIMIT 1').first();
}

export async function allGarages(db) {
  return (await db.prepare('SELECT * FROM garages ORDER BY id').all()).results;
}

export async function seedDemo(db, todayIso) {
  let garage = await firstGarage(db);
  const defaults = [DEMO_GARAGE.name, DEMO_GARAGE.phone, JSON.stringify(DEFAULT_REMINDER_DAYS), DEFAULT_TEMPLATE, DEFAULT_EMAIL_TEMPLATE, DEFAULT_BOTH_RULE];
  if (!garage) {
    await db
      .prepare('INSERT INTO garages (name, phone, reminder_days, template, email_template, both_rule) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(...defaults)
      .run();
    garage = await firstGarage(db);
  } else {
    await db
      .prepare('UPDATE garages SET name = ?, phone = ?, reminder_days = ?, template = ?, email_template = ?, both_rule = ?, contact_email = NULL WHERE id = ?')
      .bind(...defaults, garage.id)
      .run();
  }
  await db.batch([
    db.prepare('DELETE FROM messages WHERE garage_id = ?').bind(garage.id),
    db.prepare('DELETE FROM customers WHERE garage_id = ?').bind(garage.id)
  ]);
  const insert = sampleCustomers(todayIso).map(c =>
    db
      .prepare('INSERT INTO customers (garage_id, name, mobile, landline, email, reg, mot_due, opted_out) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(garage.id, c.name, c.mobile, c.landline, c.email, c.reg, c.mot_due, c.opted_out)
  );
  await db.batch(insert);
  return firstGarage(db);
}

export async function listCustomers(db, garageId) {
  return (await db.prepare('SELECT * FROM customers WHERE garage_id = ? ORDER BY mot_due, name').bind(garageId).all()).results;
}

export async function countCustomers(db, garageId) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM customers WHERE garage_id = ?').bind(garageId).first();
  return row ? Number(row.n) : 0;
}

// Adds the car, or updates it if the garage already has that registration.
export function upsertCustomerStatement(db, garageId, c) {
  return db
    .prepare(
      `INSERT INTO customers (garage_id, name, mobile, landline, email, reg, mot_due, dvla_checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (garage_id, reg) DO UPDATE SET
         name = excluded.name, mobile = excluded.mobile, landline = excluded.landline, email = excluded.email,
         mot_due = excluded.mot_due, dvla_checked = excluded.dvla_checked`
    )
    .bind(garageId, c.name, c.mobile, c.landline, c.email, c.reg, c.mot_due, c.dvla_checked ?? null);
}

export async function getCustomer(db, garageId, id) {
  return db.prepare('SELECT * FROM customers WHERE garage_id = ? AND id = ?').bind(garageId, id).first();
}

export async function updateCustomer(db, garageId, id, fields) {
  const sets = [];
  const args = [];
  if (fields.opted_out !== undefined) { sets.push('opted_out = ?'); args.push(fields.opted_out ? 1 : 0); }
  if (fields.mot_due !== undefined) { sets.push('mot_due = ?'); args.push(fields.mot_due); }
  if (sets.length === 0) return;
  await db.prepare(`UPDATE customers SET ${sets.join(', ')} WHERE garage_id = ? AND id = ?`).bind(...args, garageId, id).run();
}

// Records that DVLA was asked about this car today and, when DVLA holds a different date, the new date.
export function dvlaCheckedStatement(db, garageId, id, todayIso, motDue) {
  return motDue
    ? db.prepare('UPDATE customers SET dvla_checked = ?, mot_due = ? WHERE garage_id = ? AND id = ?').bind(todayIso, motDue, garageId, id)
    : db.prepare('UPDATE customers SET dvla_checked = ? WHERE garage_id = ? AND id = ?').bind(todayIso, garageId, id);
}

export async function deleteCustomer(db, garageId, id) {
  await db.batch([
    db.prepare('DELETE FROM messages WHERE garage_id = ? AND customer_id = ?').bind(garageId, id),
    db.prepare('DELETE FROM customers WHERE garage_id = ? AND id = ?').bind(garageId, id)
  ]);
}

// Texts and emails, newest first.
export async function listMessages(db, garageId, limit = 200) {
  return (
    await db
      .prepare("SELECT * FROM messages WHERE garage_id = ? AND channel IN ('sms', 'email') ORDER BY run_date DESC, id DESC LIMIT ?")
      .bind(garageId, limit)
      .all()
  ).results;
}

// The call list: still-to-ring first, then soonest MOT.
export async function listCalls(db, garageId, limit = 200) {
  return (
    await db
      .prepare("SELECT * FROM messages WHERE garage_id = ? AND channel = 'call' ORDER BY status DESC, mot_due, id LIMIT ?")
      .bind(garageId, limit)
      .all()
  ).results;
}

export async function getCall(db, garageId, id) {
  return db.prepare("SELECT * FROM messages WHERE garage_id = ? AND id = ? AND channel = 'call'").bind(garageId, id).first();
}

export async function setCallStatus(db, garageId, id, status) {
  await db.prepare("UPDATE messages SET status = ? WHERE garage_id = ? AND id = ? AND channel = 'call'").bind(status, garageId, id).run();
}

export async function sentStages(db, garageId) {
  return (await db.prepare('SELECT customer_id, stage, mot_due, channel FROM messages WHERE garage_id = ?').bind(garageId).all()).results;
}

export async function counts(db, garageId) {
  const row = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN channel IN ('sms', 'email') THEN 1 ELSE 0 END) AS messages,
         SUM(CASE WHEN channel = 'call' AND status = 'to_call' THEN 1 ELSE 0 END) AS to_call
       FROM messages WHERE garage_id = ?`
    )
    .bind(garageId)
    .first();
  return { messages: Number((row && row.messages) || 0), toCall: Number((row && row.to_call) || 0) };
}

export function insertMessageStatement(db, garageId, m) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO messages (garage_id, customer_id, channel, stage, mot_due, to_name, to_address, reg, subject, body, parts, status, run_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(garageId, m.customer_id, m.channel, m.stage, m.mot_due, m.to_name, m.to_address, m.reg, m.subject, m.body, m.parts, m.status, m.run_date);
}

export async function saveSettings(db, garageId, s) {
  await db
    .prepare('UPDATE garages SET name = ?, phone = ?, reminder_days = ?, template = ?, email_template = ?, both_rule = ? WHERE id = ?')
    .bind(s.name, s.phone, JSON.stringify(s.reminderDays), s.template, s.emailTemplate, s.bothRule, garageId)
    .run();
}

// The details a garage can change itself: its name, booking number and where its weekly summary goes.
export async function saveDetails(db, garageId, d) {
  await db.prepare('UPDATE garages SET name = ?, phone = ?, contact_email = ? WHERE id = ?').bind(d.name, d.phone, d.contactEmail, garageId).run();
}

// Every text, email and call-list entry for a garage, oldest first.
export async function allActivity(db, garageId) {
  return (await db.prepare('SELECT * FROM messages WHERE garage_id = ? ORDER BY run_date, id').bind(garageId).all()).results;
}
