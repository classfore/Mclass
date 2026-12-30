// 브라우저 저장소(IndexedDB) — lib/db.js 와 **같은 함수**를 제공합니다.
//
// config.js 의 storage 가 "browser" 이면 local/boot.js 가 lib/db.js 대신 이 파일을 씁니다.
// 데이터는 **이 컴퓨터의 이 브라우저**에만 저장되고 인터넷으로 나가지 않습니다.
// 서버 코드가 쓰는 질의(eq·neq·lt·lte·gt·gte·is, order, limit, select)만 지원합니다.

export class DbInputError extends Error {
  constructor(message) { super(message); this.name = "DbInputError"; }
}
export const STORE = "browser";
export function dbConfigured() { return true; }
export function urlProblem() { return null; }

const NAME = "mclass", VERSION = 1;
export const TABLES = ["students", "textbooks", "daily_records", "tasks"];
const now = () => new Date().toISOString();

// 새 줄의 기본값 (sql/setup.sql 과 같게)
const 기본값 = {
  students: () => ({ name: null, student_code: null, pin: null, phone: null, grade: null, school: null, teacher: null, class_minutes: 120, status: "재원", schedule: {}, books: {} }),
  textbooks: () => ({ subject: null, name: null, price: null, stock_total: null, distributed: 0, units: [], step: 1 }),
  daily_records: () => ({ student_id: null, date: null, check_in: null, check_out: null, lateness: null, attitude: "상", homework: "상", voca_test: null, voca_score: null, progress: {}, books: {}, note: null, parent_note: null, kakao_sent: "미전송", report_sent: "미전송", retest_sent: null }),
  tasks: () => ({ student_id: null, date: null, kind: "집", subject: null, title: null, done: false, done_at: null, auto: false }),
};
const 겹치면안됨 = { daily_records: ["student_id", "date"], textbooks: ["name"] };

let 열린것 = null;
function open() {
  return 열린것 ||= new Promise((ok, no) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      for (const t of TABLES) {
        const s = r.result.createObjectStore(t, { keyPath: "id" });
        if (t === "daily_records" || t === "tasks") { s.createIndex("date", "date"); s.createIndex("student_id", "student_id"); }
      }
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { 열린것 = null; no(new Error("이 브라우저에서는 저장할 수 없어요. 시크릿(InPrivate) 창이면 일반 창으로 열어주세요.")); };
  });
}

// 한 작업(트랜잭션) 안에서 fn 을 돌리고, **저장이 끝난 뒤** 값을 돌려줍니다.
async function 작업(tables, mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const tx = db.transaction(tables, mode);
    let 값, 오류 = null;
    tx.oncomplete = () => ok(값);
    tx.onerror = tx.onabort = () => no(오류 || (tx.error?.name === "QuotaExceededError"
      ? new Error("브라우저 저장 공간이 부족해요. 컴퓨터 용량을 확인해 주세요.")
      : tx.error || new Error("저장하지 못했어요.")));
    fn(tx).then((v) => { 값 = v; }, (e) => { 오류 = e; try { tx.abort(); } catch { no(e); } });
  });
}
const 요청 = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

const 비교 = (a, b) => typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "ko");
const 순서 = (a, b) => typeof a === "number" ? a - Number(b) : (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

function 질의(query) {
  const p = new URLSearchParams(query || "");
  const 조건 = [];
  for (const [k, v] of p) {
    if (["select", "order", "limit"].includes(k)) continue;
    const m = /^([a-z]+)\.([\s\S]*)$/.exec(v);
    if (!m) throw new Error(`알 수 없는 조건: ${k}=${v}`);
    조건.push({ k, op: m[1], v: m[2] });
  }
  const 맞나 = (r) => 조건.every(({ k, op, v }) => {
    const x = r[k];
    if (op === "is") return v === "null" ? x == null : x === (v === "true");
    if (x == null) return false;
    const c = 순서(x, v);
    switch (op) {
      case "eq": return String(x) === v;
      case "neq": return String(x) !== v;
      case "lt": return c < 0;
      case "lte": return c <= 0;
      case "gt": return c > 0;
      case "gte": return c >= 0;
      default: throw new Error(`알 수 없는 조건: ${op}`);
    }
  });
  return { p, 조건, 맞나 };
}

async function 찾기(tx, table, q) {
  const s = tx.objectStore(table);
  const eq = (k) => q.조건.find((c) => c.k === k && c.op === "eq")?.v;
  let rows;
  if (eq("id") !== undefined) { const one = await 요청(s.get(eq("id"))); rows = one ? [one] : []; }
  else {
    const 색인 = ["student_id", "date"].find((k) => eq(k) !== undefined && s.indexNames.contains(k));
    rows = await 요청(색인 ? s.index(색인).getAll(eq(색인)) : s.getAll());
  }
  return rows.filter(q.맞나);
}

export async function select(table, query = "") {
  if (!TABLES.includes(table)) return [];   // 월말평가서 등 여기서 안 쓰는 표
  const q = 질의(query);
  let rows = await 작업([table], "readonly", (tx) => 찾기(tx, table, q));
  const order = q.p.get("order");
  if (order) {
    const cols = order.split(",").map((o) => { const [c, d] = o.split("."); return [c, d === "desc" ? -1 : 1]; });
    rows.sort((a, b) => {
      for (const [c, d] of cols) {
        if (a[c] == null && b[c] == null) continue;
        if (a[c] == null) return d;       // 빈 값: 오름차순이면 뒤, 내림차순이면 앞 (PostgreSQL 과 같게)
        if (b[c] == null) return -d;
        const r = 비교(a[c], b[c]);
        if (r) return r * d;
      }
      return 0;
    });
  }
  const limit = q.p.get("limit");
  if (limit) rows = rows.slice(0, Number(limit));
  const sel = q.p.get("select");
  if (sel && sel !== "*") {
    const cols = sel.split(",").map((c) => c.trim());
    rows = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
  }
  return rows;
}

async function 겹치나(tx, table, row) {
  const cols = 겹치면안됨[table];
  if (!cols) return;
  const q = 질의(new URLSearchParams(cols.map((c) => [c, `eq.${row[c]}`])).toString());
  if ((await 찾기(tx, table, q)).some((r) => r.id !== row.id)) throw new DbInputError("같은 값이 이미 있어요. 화면을 새로고침한 뒤 다시 해주세요.");
}

export async function insert(table, rows) {
  const list = JSON.parse(JSON.stringify(Array.isArray(rows) ? rows : [rows]));
  const 관련 = "student_id" in 기본값[table]() ? [table, "students"] : [table];
  return 작업(관련, "readwrite", async (tx) => {
    const out = [];
    for (const r of list) {
      const row = { ...기본값[table](), ...r, id: r.id || crypto.randomUUID(), created_at: now() };
      if (관련.length > 1 && !(await 요청(tx.objectStore("students").get(String(row.student_id)))))
        throw new DbInputError("이미 지워졌거나 없는 학생이에요. 화면을 새로고침한 뒤 다시 해주세요.");
      await 겹치나(tx, table, row);
      await 요청(tx.objectStore(table).add(row));
      out.push(row);
    }
    return out;
  });
}

export async function patch(table, query, body) {
  const 바꿀것 = JSON.parse(JSON.stringify(body));
  return 작업([table], "readwrite", async (tx) => {
    const out = [];
    for (const r of await 찾기(tx, table, 질의(query))) {
      const row = { ...r, ...바꿀것, id: r.id };
      await 겹치나(tx, table, row);
      await 요청(tx.objectStore(table).put(row));
      out.push(row);
    }
    return out;
  });
}

export async function remove(table, query) {
  const 딸린 = table === "students" ? ["daily_records", "tasks"] : [];
  return 작업([table, ...딸린], "readwrite", async (tx) => {
    for (const r of await 찾기(tx, table, 질의(query))) {
      tx.objectStore(table).delete(r.id);
      for (const t of 딸린) for (const x of await 찾기(tx, t, 질의(`student_id=eq.${r.id}`))) tx.objectStore(t).delete(x.id);
    }
    return true;
  });
}

// ── 백업 ──
export async function exportAll() {
  const tables = await 작업(TABLES, "readonly", async (tx) => {
    const o = {};
    for (const t of TABLES) o[t] = await 요청(tx.objectStore(t).getAll());
    return o;
  });
  return { app: "mclass", version: 1, saved_at: now(), tables };
}

// 지금 내용을 **통째로 바꿉니다**. 파일이 이상하면 아무것도 바꾸지 않습니다.
export async function importAll(data) {
  const ok = data?.app === "mclass" && data.version === 1 && TABLES.every((t) =>
    Array.isArray(data.tables?.[t]) && data.tables[t].every((r) => r && typeof r.id === "string"));
  if (!ok) throw new DbInputError("Mclass 백업 파일이 아니에요.");
  await 작업(TABLES, "readwrite", async (tx) => {
    for (const t of TABLES) {
      const s = tx.objectStore(t);
      s.clear();
      for (const r of data.tables[t]) s.put(r);
    }
  });
  return data.tables.students.length;
}
