import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// The book is append-only. SQLite itself refuses to change or delete a line;
// "undo" is a new line that points at the old one.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS traders(
  chat_id INTEGER PRIMARY KEY, name TEXT, page_token TEXT UNIQUE NOT NULL,
  speak INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS batches(
  id INTEGER PRIMARY KEY, chat_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('entry','undo')),
  target INTEGER REFERENCES batches(id), source_key TEXT NOT NULL, words TEXT, created_at INTEGER NOT NULL,
  UNIQUE(chat_id, source_key), UNIQUE(target));
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES batches(id), chat_id INTEGER NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('sale_cash','sale_credit','payment','debt','stock_in','stock_count','expense')),
  item TEXT, unit TEXT NOT NULL DEFAULT '', qty_milli INTEGER, unit_kobo INTEGER,
  amount_kobo INTEGER NOT NULL DEFAULT 0 CHECK(amount_kobo >= 0), customer TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS entries_chat ON entries(chat_id, created_at);
CREATE VIEW IF NOT EXISTS live AS SELECT * FROM entries
  WHERE batch_id NOT IN (SELECT target FROM batches WHERE target IS NOT NULL);
CREATE TRIGGER IF NOT EXISTS entries_no_update BEFORE UPDATE ON entries BEGIN SELECT RAISE(ABORT,'the book is append-only'); END;
CREATE TRIGGER IF NOT EXISTS entries_no_delete BEFORE DELETE ON entries BEGIN SELECT RAISE(ABORT,'the book is append-only'); END;
CREATE TRIGGER IF NOT EXISTS batches_no_update BEFORE UPDATE ON batches BEGIN SELECT RAISE(ABORT,'the book is append-only'); END;
CREATE TRIGGER IF NOT EXISTS batches_no_delete BEFORE DELETE ON batches BEGIN SELECT RAISE(ABORT,'the book is append-only'); END;
CREATE TABLE IF NOT EXISTS pending(
  chat_id INTEGER PRIMARY KEY, id TEXT NOT NULL, kind TEXT NOT NULL, words TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS seen(update_id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage(chat_id INTEGER, day TEXT, calls INTEGER NOT NULL, PRIMARY KEY(chat_id, day));
CREATE TABLE IF NOT EXISTS summaries(chat_id INTEGER, day TEXT, PRIMARY KEY(chat_id, day));
`;

const HOUR = 3600e3;
const LAGOS = 1 * HOUR; // West Africa Time: UTC+1 all year
export const dayKey = (now) => new Date(now + LAGOS).toISOString().slice(0, 10);
export const startOfDay = (now) => Math.floor((now + LAGOS) / (24 * HOUR)) * 24 * HOUR - LAGOS;

export function period(name, now) {
  const today = startOfDay(now), day = 24 * HOUR;
  if (name === 'yesterday') return [today - day, today];
  if (name === 'week') return [today - 6 * day, now + 1];
  if (name === 'month') return [today - 29 * day, now + 1];
  if (name === 'all') return [0, now + 1];
  return [today, now + 1];
}

export function openBook(path, clock = Date.now) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);
  const cache = new Map();
  const q = (sql) => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  const book = {
    db, clock,
    close: () => db.close(),
    trader(chat, name) {
      q('INSERT OR IGNORE INTO traders(chat_id,name,page_token,created_at) VALUES(?,?,?,?)').run(chat, name ?? null, randomBytes(24).toString('hex'), clock());
      return q('SELECT * FROM traders WHERE chat_id=?').get(chat);
    },
    traderByToken: (t) => q('SELECT * FROM traders WHERE page_token=?').get(String(t)),
    setSpeak: (chat, on) => q('UPDATE traders SET speak=? WHERE chat_id=?').run(on ? 1 : 0, chat),
    activeTraders: (since) => q('SELECT * FROM traders WHERE chat_id IN (SELECT chat_id FROM entries WHERE created_at>=?)').all(since),

    /** Writes checked entries as one batch. The same message can never be written twice. */
    record(chat, sourceKey, words, entries) {
      return tx(() => {
        const old = q('SELECT id FROM batches WHERE chat_id=? AND source_key=?').get(chat, sourceKey);
        if (old) return { id: old.id, duplicate: true };
        const now = clock();
        const id = Number(q("INSERT INTO batches(chat_id,kind,source_key,words,created_at) VALUES(?,'entry',?,?,?)").run(chat, sourceKey, words, now).lastInsertRowid);
        for (const e of entries)
          q('INSERT INTO entries(batch_id,chat_id,type,item,unit,qty_milli,unit_kobo,amount_kobo,customer,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
            .run(id, chat, e.type, e.item ?? null, e.unit ?? '', e.qtyMilli ?? null, e.unitKobo ?? null, e.amountKobo ?? 0, e.customer ?? null, now);
        return { id, duplicate: false };
      });
    },
    wasWritten: (chat, sourceKey) => !!q('SELECT 1 x FROM batches WHERE chat_id=? AND source_key=?').get(chat, sourceKey),
    /** Undoes one batch, or the newest one still standing. Returns its entries, or null. */
    undo(chat, sourceKey, batchId) {
      return tx(() => {
        const open = "SELECT * FROM batches WHERE chat_id=? AND kind='entry' AND id NOT IN (SELECT target FROM batches WHERE target IS NOT NULL)";
        const b = batchId ? q(open + ' AND id=?').get(chat, batchId) : q(open + ' ORDER BY id DESC LIMIT 1').get(chat);
        if (!b) return null;
        q("INSERT INTO batches(chat_id,kind,target,source_key,created_at) VALUES(?,'undo',?,?,?)").run(chat, b.id, sourceKey, clock());
        return q('SELECT * FROM entries WHERE batch_id=?').all(b.id);
      });
    },

    items: (chat) => q('SELECT item, unit, max(id) m FROM live WHERE chat_id=? AND item IS NOT NULL AND type<>\'expense\' GROUP BY item, unit ORDER BY m DESC').all(chat),
    customers: (chat) => q('SELECT customer, max(id) m FROM live WHERE chat_id=? AND customer IS NOT NULL GROUP BY customer ORDER BY m DESC').all(chat).map((r) => r.customer),
    lastPrice: (chat, item, unit) => q("SELECT unit_kobo FROM live WHERE chat_id=? AND item=? AND unit=? AND type IN ('sale_cash','sale_credit') AND unit_kobo IS NOT NULL ORDER BY id DESC LIMIT 1").get(chat, item, unit)?.unit_kobo ?? null,
    debts: (chat) => q("SELECT customer, sum(CASE WHEN type='payment' THEN -amount_kobo ELSE amount_kobo END) owed FROM live WHERE chat_id=? AND type IN ('sale_credit','debt','payment') AND customer IS NOT NULL GROUP BY customer HAVING owed<>0 ORDER BY owed DESC").all(chat),
    debtOf: (chat, customer) => book.debts(chat).find((d) => d.customer === customer)?.owed ?? 0,

    /** Stock is known only for items that were counted or bought in. */
    stock(chat) {
      const rows = q("SELECT item, unit, type, qty_milli FROM live WHERE chat_id=? AND qty_milli IS NOT NULL AND type<>'expense' ORDER BY id").all(chat);
      const map = new Map();
      for (const r of rows) {
        const k = `${r.item}\u0000${r.unit}`;
        const s = map.get(k) ?? { item: r.item, unit: r.unit, left: 0, base: 0, tracked: false };
        if (r.type === 'stock_count') { s.left = s.base = r.qty_milli; s.tracked = true; }
        else if (r.type === 'stock_in') { if (!s.tracked) s.left = 0; s.left += r.qty_milli; s.base = s.left; s.tracked = true; }
        else s.left -= r.qty_milli;
        map.set(k, s);
      }
      return [...map.values()].filter((s) => s.tracked).map((s) => ({ ...s, low: s.left <= Math.max(2000, s.base * 0.2) }));
    },

    totals(chat, from, to) {
      const t = Object.fromEntries(q('SELECT type, sum(amount_kobo) k FROM live WHERE chat_id=? AND created_at>=? AND created_at<? GROUP BY type').all(chat, from, to).map((r) => [r.type, r.k]));
      const cash = t.sale_cash ?? 0, credit = t.sale_credit ?? 0, paid = t.payment ?? 0, spent = t.expense ?? 0;
      return { cash, credit, sales: cash + credit, paid, spent, inHand: cash + paid - spent };
    },
    topItems: (chat, from, to) => q("SELECT item, unit, sum(qty_milli) qty, sum(amount_kobo) k FROM live WHERE chat_id=? AND created_at>=? AND created_at<? AND type IN ('sale_cash','sale_credit') GROUP BY item, unit ORDER BY k DESC LIMIT 5").all(chat, from, to),
    recent: (chat, n = 40) => q('SELECT e.*, b.words, EXISTS(SELECT 1 FROM batches u WHERE u.target=e.batch_id) undone FROM entries e JOIN batches b ON b.id=e.batch_id WHERE e.chat_id=? ORDER BY e.id DESC LIMIT ?').all(chat, n),

    pending(chat) {
      const p = q('SELECT * FROM pending WHERE chat_id=?').get(chat);
      if (!p || clock() - p.created_at > HOUR / 2) return null;
      return { ...p, payload: JSON.parse(p.payload) };
    },
    setPending(chat, kind, words, payload) {
      const id = randomBytes(6).toString('hex');
      q('INSERT OR REPLACE INTO pending(chat_id,id,kind,words,payload,created_at) VALUES(?,?,?,?,?,?)').run(chat, id, kind, words, JSON.stringify(payload), clock());
      return id;
    },
    clearPending: (chat) => q('DELETE FROM pending WHERE chat_id=?').run(chat),

    wasSeen: (u) => !!q('SELECT 1 x FROM seen WHERE update_id=?').get(u),
    markSeen: (u) => q('INSERT OR IGNORE INTO seen VALUES(?,?)').run(u, clock()),
    /** Counts one paid call; false once the day's limit is reached. */
    spend(chat, limit) {
      const day = dayKey(clock());
      if ((q('SELECT calls FROM usage WHERE chat_id=? AND day=?').get(chat, day)?.calls ?? 0) >= limit) return false;
      q('INSERT INTO usage VALUES(?,?,1) ON CONFLICT(chat_id,day) DO UPDATE SET calls=calls+1').run(chat, day);
      return true;
    },
    claimSummary: (chat, day) => q('INSERT OR IGNORE INTO summaries VALUES(?,?)').run(chat, day).changes === 1,
    releaseSummary: (chat, day) => q('DELETE FROM summaries WHERE chat_id=? AND day=?').run(chat, day),
  };
  return book;
}
