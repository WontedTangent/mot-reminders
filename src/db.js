// MOT Reminders: storage. Works with Cloudflare D1 (and the stand-in used in tests).
import { DEFAULT_REMINDER_DAYS, DEFAULT_TEMPLATE, sampleCustomers } from './engine.js';

export const DEMO_GARAGE = { name: 'Riverside Motors', phone: '01632 960123' };

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS garages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     phone TEXT NOT NULL,
     reminder_days TEXT NOT NULL,
     template TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS customers (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     garage_id INTEGER NOT NULL REFERENCES garages(id),
     name TEXT NOT NULL,
     mobile TEXT NOT NULL,
     reg TEXT NOT NULL,
     mot_due TEXT NOT NULL,
     opted_out INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // One row per car per garage: adding the same registration again updates it.
  `CREATE UNIQUE INDEX IF NOT EXISTS customers_garage_reg ON customers (garage_id, reg)`,
  `CREATE TABLE IF NOT EXISTS messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     garage_id INTEGER NOT NULL REFERENCES garages(id),
     customer_id INTEGER NOT NULL REFERENCES customers(id),
     stage INTEGER NOT NULL,
     mot_due TEXT NOT NULL,
     to_name TEXT NOT NULL,
     to_mobile TEXT NOT NULL,
     reg TEXT NOT NULL,
     body TEXT NOT NULL,
     parts INTEGER NOT NULL,
     status TEXT NOT NULL DEFAULT 'dry_run',
     run_date TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // The guarantee behind "never the same reminder twice for the same MOT".
  `CREATE UNIQUE INDEX IF NOT EXISTS messages_once ON messages (customer_id, stage, mot_due)`
];

export async function ensureSchema(db) {
  await db.batch(SCHEMA.map(sql => db.prepare(sql)));
}

export async function firstGarage(db) {
  return db.prepare('SELECT * FROM garages ORDER BY id LIMIT 1').first();
}

export async function allGarages(db) {
  return (await db.prepare('SELECT * FROM garages ORDER BY id').all()).results;
}

export async function seedDemo(db, todayIso) {
  let garage = await firstGarage(db);
  if (!garage) {
    await db
      .prepare('INSERT INTO garages (name, phone, reminder_days, template) VALUES (?, ?, ?, ?)')
      .bind(DEMO_GARAGE.name, DEMO_GARAGE.phone, JSON.stringify(DEFAULT_REMINDER_DAYS), DEFAULT_TEMPLATE)
      .run();
    garage = await firstGarage(db);
  } else {
    await db
      .prepare('UPDATE garages SET name = ?, phone = ?, reminder_days = ?, template = ? WHERE id = ?')
      .bind(DEMO_GARAGE.name, DEMO_GARAGE.phone, JSON.stringify(DEFAULT_REMINDER_DAYS), DEFAULT_TEMPLATE, garage.id)
      .run();
  }
  await db.batch([
    db.prepare('DELETE FROM messages WHERE garage_id = ?').bind(garage.id),
    db.prepare('DELETE FROM customers WHERE garage_id = ?').bind(garage.id)
  ]);
  const insert = sampleCustomers(todayIso).map(c =>
    db
      .prepare('INSERT INTO customers (garage_id, name, mobile, reg, mot_due, opted_out) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(garage.id, c.name, c.mobile, c.reg, c.mot_due, c.opted_out)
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
      `INSERT INTO customers (garage_id, name, mobile, reg, mot_due) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (garage_id, reg) DO UPDATE SET name = excluded.name, mobile = excluded.mobile, mot_due = excluded.mot_due`
    )
    .bind(garageId, c.name, c.mobile, c.reg, c.mot_due);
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

export async function deleteCustomer(db, garageId, id) {
  await db.batch([
    db.prepare('DELETE FROM messages WHERE garage_id = ? AND customer_id = ?').bind(garageId, id),
    db.prepare('DELETE FROM customers WHERE garage_id = ? AND id = ?').bind(garageId, id)
  ]);
}

export async function listMessages(db, garageId, limit = 200) {
  return (
    await db.prepare('SELECT * FROM messages WHERE garage_id = ? ORDER BY run_date DESC, id DESC LIMIT ?').bind(garageId, limit).all()
  ).results;
}

export async function sentStages(db, garageId) {
  return (await db.prepare('SELECT customer_id, stage, mot_due FROM messages WHERE garage_id = ?').bind(garageId).all()).results;
}

export async function countMessages(db, garageId) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM messages WHERE garage_id = ?').bind(garageId).first();
  return row ? Number(row.n) : 0;
}

export function insertMessageStatement(db, garageId, m) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO messages (garage_id, customer_id, stage, mot_due, to_name, to_mobile, reg, body, parts, status, run_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'dry_run', ?)`
    )
    .bind(garageId, m.customer_id, m.stage, m.mot_due, m.to_name, m.to_mobile, m.reg, m.body, m.parts, m.run_date);
}

export async function saveSettings(db, garageId, s) {
  await db
    .prepare('UPDATE garages SET name = ?, phone = ?, reminder_days = ?, template = ? WHERE id = ?')
    .bind(s.name, s.phone, JSON.stringify(s.reminderDays), s.template, garageId)
    .run();
}
