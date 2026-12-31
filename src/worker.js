/**
 * ĐIỂM DANH – Cloudflare Worker (API cho public/index.html và app Android)
 * Dữ liệu lưu trong D1 (binding DB).
 * Quy trình: Trợ giảng điểm danh + đánh giá theo ngày (nháp) -> cuối ngày "Gửi giáo viên"
 *            -> Giáo viên duyệt / xác nhận -> tổng hợp theo học sinh, theo tháng, gửi phụ huynh.
 * Học sinh: lấy từ Web Trả Bài (POST get3DClassroomSync kèm PIN giáo viên của Web Trả Bài) + học sinh giáo viên thêm tay.
 * Bài học & điểm trả bài: Web Trả Bài (POST getDiemDanh kèm PIN đó).
 */
import { canChuY } from './can-chu-y.js';
import { BANG_SAI_MA, BAO_KHOA, biKhoa } from './khoa-sai-ma.js';

const STATUSES = ['present', 'late', 'excused', 'absent'];
const HW_STATUSES = ['', 'done', 'inclass', 'partial', 'none'];
const CACHE_MS = 10 * 60 * 1000;
const DEFAULT_SLOTS = ['08:00 - 09:30', '09:30 - 11:00', '14:00 - 15:30', '16:00 - 17:30', '17:30 - 19:00', '19:00 - 20:30'];
const APK_URL = 'https://github.com/Caubecute/diemdanh/releases/latest/download/DiemDanh.apk';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (message, status = 400, extra = {}) => json({ ok: false, message, ...extra }, status);
const now = () => Date.now();
const str = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
const score = v => { const n = Math.round(Number(v)); return v === '' || v == null || !Number.isFinite(n) ? null : Math.min(10, Math.max(0, n)); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = s => /^\d{4}-\d{2}$/.test(s);
const key = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

// ---------- Tự nâng cấp cấu trúc bảng (chạy 1 lần mỗi lần khởi động worker) ----------
let schemaReady = null;
function ensureSchema(env) {
  if (!schemaReady) schemaReady = (async () => {
    await env.DB.batch([
      env.DB.prepare(BANG_SAI_MA),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, date TEXT NOT NULL, student TEXT NOT NULL, grade TEXT DEFAULT '', ta TEXT DEFAULT '', slot TEXT DEFAULT '',
        status TEXT DEFAULT 'present', att INTEGER, hw INTEGER, lesson TEXT DEFAULT '', note TEXT DEFAULT '', todo TEXT DEFAULT '', teacher_note TEXT DEFAULT '', state TEXT DEFAULT 'draft', updated_at INTEGER)`),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS duplicate_archive (event TEXT PRIMARY KEY, date TEXT, kept TEXT, original TEXT NOT NULL, reason TEXT, archived_at INTEGER, valid INTEGER NOT NULL CHECK(valid=1))'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_rec_date ON records(date)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS month_evals (month TEXT NOT NULL, student TEXT NOT NULL, text TEXT DEFAULT \'\', updated_at INTEGER, PRIMARY KEY (month, student))'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT, updated_at INTEGER)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS students_extra (k TEXT PRIMARY KEY, name TEXT NOT NULL, grade TEXT DEFAULT \'\', reminder TEXT DEFAULT \'\', manual INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, updated_at INTEGER)')
    ]);
    const { results } = await env.DB.prepare('PRAGMA table_info(records)').all();
    const have = new Set(results.map(c => c.name));
    const add = [];
    if (!have.has('hw_status')) add.push(env.DB.prepare("ALTER TABLE records ADD COLUMN hw_status TEXT DEFAULT ''"));
    if (!have.has('trabai')) add.push(env.DB.prepare("ALTER TABLE records ADD COLUMN trabai TEXT DEFAULT ''"));
    if (!have.has('student_key')) add.push(env.DB.prepare('ALTER TABLE records ADD COLUMN student_key TEXT'));
    if (!have.has('account_id')) add.push(env.DB.prepare('ALTER TABLE records ADD COLUMN account_id TEXT'));
    if (add.length) try { await env.DB.batch(add); } catch (err) {
      // A second Worker may have migrated the same database while this one started.
      const cols = (await env.DB.prepare('PRAGMA table_info(records)').all()).results;
      if (!['hw_status','trabai','student_key','account_id'].every(k => cols.some(c => c.name === k))) throw err;
    }
    // Legacy rows remain intact (NULL keys). saveRecords also checks their labels.
    await env.DB.batch([
      env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_day_label ON records(date, student_key)'),
      env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_day_account ON records(date, account_id)')
    ]);
  })().catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

// ---------- meta (cài đặt, bộ nhớ đệm) ----------
async function metaGet(env, k) { return env.DB.prepare('SELECT v, updated_at FROM meta WHERE k = ?').bind(k).first(); }
function metaSet(env, k, v) {
  return env.DB.prepare('INSERT INTO meta (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at').bind(k, v, now()).run();
}
async function getSettings(env) {
  const row = await metaGet(env, 'settings');
  let s = {}; try { s = row ? JSON.parse(row.v) : {}; } catch (e) {}
  return { slots: Array.isArray(s.slots) && s.slots.length ? s.slots : DEFAULT_SLOTS, teacherName: s.teacherName || 'Ms. Nghi', school: s.school || 'MS. NGHI ENGLISH' };
}

// ---------- mật khẩu ----------
function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
// Kho mã này công khai nên không có mật khẩu mặc định. Mật khẩu mặc định trước đây coi như chưa đặt.
const LEAKED_PASS = '130213';
// Mã đặt trong tab Cài đặt (bảng meta) được ưu tiên hơn secret trên Cloudflare.
async function secrets(env) {
  const { results } = await env.DB.prepare("SELECT k, v FROM meta WHERE k IN ('teacher_pass', 'ta_pin', 'trabai_pin')").all();
  const saved = Object.fromEntries(results.map(r => [r.k, r.v]));
  const pick = (...list) => list.map(v => String(v || '').trim()).find(v => v && v !== LEAKED_PASS) || '';
  return { teacher: pick(saved.teacher_pass, env.TEACHER_PASS), ta: pick(saved.ta_pin, env.TA_PIN), trabai: String(saved.trabai_pin || env.TRABAI_PIN || '').trim() };
}

function cleanRecord(r) {
  return {
    id: str(r.id, 80), date: str(r.date, 10), student: str(r.student, 120).replace(/\s+/g, ' '), grade: str(r.grade, 60),
    ta: str(r.ta, 80), slot: str(r.slot, 80), status: STATUSES.includes(r.status) ? r.status : 'present',
    att: score(r.att), hw: score(r.hw), hw_status: HW_STATUSES.includes(r.hw_status) ? r.hw_status : '',
    lesson: str(r.lesson, 300), note: str(r.note), todo: str(r.todo), trabai: str(r.trabai, 600), teacher_note: str(r.teacher_note)
  };
}

// ---------- gọi Apps Script ----------
async function fetchJson(url, ms = 25000, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ctl.signal, cf: { cacheTtl: 0 }, ...(body ? { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) } : {}) });
    if (!res.ok) throw new Error('mã ' + res.status);
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { throw new Error('trả về không phải dữ liệu (cần triển khai Apps Script cho "Bất kỳ ai")'); }
  } finally { clearTimeout(t); }
}
const withApi = (url, api) => url + (url.includes('?') ? '&' : '?') + 'api=' + api;

// ---------- Học sinh: Web Trả Bài + học sinh thêm tay ----------
// Older records use the display label as a key. Do not assign ambiguous history
// to either student. Keep labels stable across reordering and class changes.
function roster(rows, previous) {
  const prior = new Map(previous.map(x=>[x.accountId,x.name]));
  const taken = new Set(previous.map(x=>key(x.name)));
  const counts = new Map(), seen = new Set();
  for (const row of rows) {
    const k = key(row?.name);
    counts.set(k,(counts.get(k)||0)+1);
  }
  return rows.map(row=>{
    const accountId = str(row?.accountId,120);
    const name = str(row?.name,120).replace(/\s+/g,' ');
    // Older roster exports lack account IDs. Only unambiguous names may be used.
    if (!accountId && name && counts.get(key(name))===1 && !previous.some(x=>x.accountId && key(x.name)===key(name)))
      return {name,grade:str(row.grade,60)||'Khác'};
    if (!accountId || !name || seen.has(accountId)) throw new Error('mã học sinh thiếu hoặc trùng');
    seen.add(accountId);
    let label = prior.get(accountId);
    if (!label) {
      label = name;
      if (counts.get(key(name))>1 || taken.has(key(name))) {
        let n=1;
        do { label = name.slice(0,105)+' ['+(n++)+']'; } while (taken.has(key(label)));
      }
    }
    taken.add(key(label));
    return {accountId,name:label,grade:str(row.grade,60)||'Khác'};
  });
}

async function getStudents(env, refresh, pin=env.TRABAI_PIN) {
  let base = [], warning = '', updatedAt = 0;
  const cached = await metaGet(env, 'students-v2');
  if (cached && !refresh && now() - cached.updated_at < CACHE_MS) { base = JSON.parse(cached.v); updatedAt = cached.updated_at; }
  else {
    try {
      if (!env.TRABAI_URL) throw new Error('chưa đặt TRABAI_URL');
      if (!pin) throw new Error('giáo viên chưa nhập PIN Web Trả Bài trong tab Cài đặt');
      const data = await fetchJson(env.TRABAI_URL, 25000, { action: 'get3DClassroomSync', pin, rosterOnly: true });
      if (data.ok === false) throw new Error(data.error || 'bị từ chối');
      if (!Array.isArray(data.students)) throw new Error('Thiếu danh sách học sinh');
      const previous = cached ? JSON.parse(cached.v) : [];
      base = roster(data.students, previous);
      if (!base.length) throw new Error('Web Trả Bài chưa có học sinh nào');
      // Reserve labels when a student leaves, including across later roster refreshes.
      const active = new Set(base.map(x => x.accountId));
      for (const x of previous) if (x.accountId && !active.has(x.accountId)) base.push({...x,inactive:true});
      await metaSet(env, 'students-v2', JSON.stringify(base)); updatedAt = now();
    } catch (e) {
      if (cached) { base = JSON.parse(cached.v); updatedAt = cached.updated_at; warning = 'Dùng danh sách đã lưu (Web Trả Bài: ' + e.message + ')'; }
      else warning = 'Chưa lấy được học sinh từ Web Trả Bài: ' + e.message;
    }
  }
  const { results: extra } = await env.DB.prepare('SELECT * FROM students_extra').all();
  const ex = new Map(extra.map(x => [x.k, x]));
  const out = [];
  for (const s of base) {
    if (s.inactive) continue;
    const x = ex.get(key(s.name));
    if (x && x.hidden) continue;
    out.push({ accountId: s.accountId, name: s.name, grade: (x && x.grade) || s.grade, reminder: (x && x.reminder) || '', source: 'trabai' });
    ex.delete(key(s.name));
  }
  for (const x of ex.values()) if (x.manual && !x.hidden) out.push({ name: x.name, grade: x.grade || 'Khác', reminder: x.reminder || '', source: 'manual' });
  const hidden = extra.filter(x => x.hidden).map(x => ({ name: x.name, grade: x.grade }));
  return { students: out, hidden, updatedAt, warning };
}

// ---------- Bài học & điểm trả bài ----------
async function getTraBai(env, refresh, pin) {
  const cached = await metaGet(env, 'trabai');
  if (cached && !refresh && now() - cached.updated_at < CACHE_MS) return { ...JSON.parse(cached.v), updatedAt: cached.updated_at };
  try {
    if (!env.TRABAI_URL) throw new Error('chưa đặt TRABAI_URL');
    if (!pin) throw new Error('giáo viên chưa nhập PIN Web Trả Bài trong tab Cài đặt');
    const data = await fetchJson(env.TRABAI_URL, 28000, { action: 'getDiemDanh', pin });
    if (data.ok === false || !Array.isArray(data.results)) throw new Error(data.error || 'bị từ chối');
    const lessons = (data.lessons || []).slice(-400).map(l => ({ grade: str(l.grade, 60), label: str(l.label, 160), date: str(l.date, 10), kind: l.kind === 'exam' ? 'exam' : 'vocab', n: Number(l.n) || 0 }));
    const progress = {};
    for (const r of data.results) {
      const k = key(r.name), score = Number(r.score) || 0, total = Number(r.total) || 0;
      if (!k) continue;
      (progress[k] = progress[k] || []).push({ date: str(r.date, 20), lesson: str(r.lesson, 160), part: str(r.part, 40), score, total, s10: total > 0 ? Math.round(score / total * 10) : 0, wrong: str(r.wrong, 300) });
    }
    for (const k of Object.keys(progress)) progress[k] = progress[k].slice(-25);
    const out = { lessons, progress, reminders: {} };
    await metaSet(env, 'trabai', JSON.stringify(out));
    return { ...out, updatedAt: now() };
  } catch (e) {
    if (cached) return { ...JSON.parse(cached.v), updatedAt: cached.updated_at, warning: 'Dùng điểm Trả Bài đã lưu (' + e.message + ')' };
    return { lessons: [], progress: {}, reminders: {}, updatedAt: 0, warning: 'Chưa lấy được điểm Trả Bài: ' + e.message };
  }
}

// ---------- Lưu bản ghi (cả loạt) ----------
async function rosterKeys(env) {
  const cached = await metaGet(env, 'students-v2');
  return new Map((cached ? JSON.parse(cached.v) : []).map(s => [key(s.name), s.accountId]));
}

async function saveRecords(env, list, teacher) {
  const rows = (Array.isArray(list) ? list : []).slice(0, 200);
  const accounts = await rosterKeys(env);
  const results = [], stmts = [], writes = [], ids = new Set(), days = new Map();
  const existing = new Map();
  for (let i=0; i<rows.length; i+=80) {
    const batch = rows.slice(i,i+80).map(x => str(x?.id,80));
    const query = 'SELECT id,date,student,account_id,state,teacher_note FROM records WHERE id IN ('+batch.map(()=>'?').join(',')+')';
    for (const old of (await env.DB.prepare(query).bind(...batch).all()).results) existing.set(old.id,old);
  }
  for (const raw of rows) {
    const r = cleanRecord(raw || {}), id = r.id, label = key(r.student);
    const reject = message => results.push({id,ok:false,message});
    if (!id || !isDate(r.date) || !label) { reject('Thiếu mã, ngày hoặc tên học sinh'); continue; }
    if (ids.has(id)) { results.push({id,ok:false,duplicate:true,message:'Mã bản ghi lặp trong cùng lượt gửi.'}); continue; }
    const old = existing.get(id);
    if (old?.state === 'final' && !teacher) {
      results.push({id,ok:false,locked:true,message:r.student+' đã được giáo viên xác nhận.'}); continue;
    }
    const account = old?.account_id || accounts.get(label) || null;
    const claimed = str(raw.accountId || raw.account_id,120);
    if ((claimed && account !== claimed) || (old && (old.date !== r.date || key(old.student) !== label))) {
      reject('Thông tin học sinh hoặc ngày đã đổi. Hãy kiểm tra lại danh sách.'); continue;
    }
    if (!days.has(r.date)) {
      const query = 'SELECT id,student,account_id FROM records WHERE date = ?';
      days.set(r.date,(await env.DB.prepare(query).bind(r.date).all()).results);
    }
    const day = days.get(r.date);
    const dup = day.find(x => x.id !== id && (key(x.student) === label || (account && x.account_id === account)));
    if (dup) {
      results.push({id,ok:false,duplicate:true,existingId:dup.id,message:r.student+' đã có điểm danh ngày này.'}); continue;
    }
    const state = teacher && ['draft','sent','final'].includes(raw.state) ? raw.state : (old?.state || 'draft');
    const tNote = teacher ? r.teacher_note : (old?.teacher_note || '');
    // The unique indexes make the decision atomic across devices. A failed insert
    // leaves other valid students in this batch unaffected.
    const values = [r.grade,r.ta,r.slot,r.status,r.att,r.hw,r.hw_status,r.lesson,r.note,r.todo,
      r.trabai,tNote,state,now(),label,account];
    if (old) {
      // Never recreate a deleted record or roll back a concurrent teacher confirmation.
      stmts.push(env.DB.prepare(`UPDATE records SET grade=?, ta=?, slot=?, status=?, att=?, hw=?, hw_status=?,
        lesson=?, note=?, todo=?, trabai=?, teacher_note=?, state=?, updated_at=?, student_key=?, account_id=?
        WHERE id=? AND date=? AND student=? AND state IS ? AND teacher_note IS ?`)
        .bind(...values,id,r.date,old.student,old.state,old.teacher_note));
    } else {
      stmts.push(env.DB.prepare(`INSERT INTO records (id,date,student,grade,ta,slot,status,att,hw,hw_status,lesson,
        note,todo,trabai,teacher_note,state,updated_at,student_key,account_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
        .bind(id,r.date,r.student,...values));
    }
    day.push({id,student:r.student,account_id:account});
    ids.add(id);
    const receipt = {id,ok:true,state};
    writes.push({receipt,r,account});
    results.push(receipt);
  }
  if (stmts.length) {
    const saved = await env.DB.batch(stmts);
    for (const [i,{receipt,r,account}] of writes.entries()) {
      if (saved[i].meta.changes > 0) continue;
      const match = await env.DB.prepare('SELECT id FROM records WHERE date=? AND (student_key=? OR account_id=?)').bind(r.date,key(r.student),account).first();
      receipt.ok = false;
      if (match && match.id !== r.id) {
        Object.assign(receipt,{duplicate:true,existingId:match.id,message:r.student+' đã được điểm danh trên thiết bị khác.'});
      } else receipt.message = 'Phiếu đã thay đổi. Hãy tải lại và kiểm tra.';
    }
  }
  return results;
}

// ---------- Nhập dữ liệu cũ từ Apps Script (sổ NhatKy) ----------
const LEGACY_STATUS = { 'có mặt đúng giờ': 'present', 'đi trễ': 'late', 'vắng có phép': 'excused', 'vắng không phép': 'absent' };
const LEGACY_HW = { 'đã nộp đủ & đúng hạn': 'done', 'làm & nộp trực tiếp tại lớp': 'inclass', 'nộp thiếu / chưa hoàn chỉnh': 'partial', 'chưa làm bài': 'none' };
async function importLegacy(env) {
  if (!env.EDUCHECK_URL) throw new Error('Chưa đặt EDUCHECK_URL');
  const data = await fetchJson(withApi(env.EDUCHECK_URL, 'attendance'), 28000);
  const logs = data.publicLogs || [];
  const accounts = await rosterKeys(env);
  const { results: have } = await env.DB.prepare('SELECT id, date, student FROM records').all();
  const ids = new Set(have.map(x => x.id)), dayKey = new Set(have.map(x => x.date + '|' + key(x.student)));
  const stmts = [];
  for (const l of logs) {
    const id = 'gs_' + str(l.id, 70), date = str(l.date, 10), student = str(l.student, 120).replace(/\s+/g, ' ');
    if (!isDate(date) || !student || ids.has(id) || dayKey.has(date + '|' + key(student))) continue;
    ids.add(id); dayKey.add(date + '|' + key(student));
    const status = LEGACY_STATUS[key(l.attendanceStatus)] || 'present';
    const state = l.submitted === '0' ? 'draft' : l.submitted === '1' ? 'sent' : 'final';
    const absent = status === 'excused' || status === 'absent';
    stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO records (id, date, student, grade, ta, slot, status, att, hw, hw_status, lesson, note, todo, trabai, teacher_note, state, updated_at, student_key, account_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, date, student, str(l.studentGroup, 60), str(l.assistant, 80), str(l.timeSlot, 80), status,
      absent || l.evaluated === '0' ? null : score(l.attendanceScore), absent || l.evaluated === '0' ? null : score(l.homeworkScore), LEGACY_HW[key(l.homeworkStatus)] || '',
      str(l.lesson, 300), str(l.taNote), str(l.dando), str(l.trabaiResult, 600), str(l.teacherEval), state, now(), key(student), accounts.get(key(student)) || null));
  }
  let imported = 0;
  for (let i = 0; i < stmts.length; i += 80) {
    for (const result of await env.DB.batch(stmts.slice(i, i + 80))) imported += result.meta.changes;
  }
  return { imported, skipped: logs.length - imported, total: logs.length };
}

function samePupil(a,b) {
  if(a.account_id && b.account_id)return a.account_id===b.account_id;
  return key(a.student)===key(b.student);
}
async function reviewDuplicates(env,month) {
  if(!isMonth(month))throw Error('Chọn tháng cần rà soát');
  const {results}=await env.DB.prepare('SELECT * FROM records WHERE date LIKE ? ORDER BY date,updated_at').bind(month+'-%').all();
  const days=new Map(),pairs=[];
  for(const r of results){
    const day=days.get(r.date)||[];
    for(const x of day)if(samePupil(x,r))pairs.push([x,r]);
    day.push(r);days.set(r.date,day);
  }
  const history=(await env.DB.prepare('SELECT * FROM duplicate_archive WHERE date LIKE ? ORDER BY archived_at DESC').bind(month+'-%').all()).results;
  return {pairs,history};
}
async function archiveDuplicate(env,body){
  const {keep,remove}=body,reason=str(body.reason,400);
  if(!keep||!remove||!reason||keep.id===remove.id)throw Error('Chọn hai phiếu và ghi lý do');
  const db=env.DB;
  const get=id=>db.prepare('SELECT * FROM records WHERE id=?').bind(id).first();
  const a=await get(keep.id),b=await get(remove.id);
  if(!a||!b||a.date!==b.date||!samePupil(a,b)||[a,b].some((row,i)=>Object.keys(row).some(k=>row[k]!==[keep,remove][i][k])))
    throw Error('Phiếu đã thay đổi hoặc không cùng học sinh. Hãy rà soát lại.');
  const event=crypto.randomUUID(),at=Date.now();
  // Bind every displayed field. Fail the batch if either record changed after review.
  const unchanged=row=>'EXISTS(SELECT 1 FROM records WHERE '+Object.keys(row).map(k=>'"'+k.replace(/"/g,'""')+'" IS ?').join(' AND ')+')';
  await db.batch([
    db.prepare('INSERT INTO duplicate_archive(event,date,kept,original,reason,archived_at,valid) VALUES(?,?,?,?,?,?,'+unchanged(a)+' AND '+unchanged(b)+')')
      .bind(event,a.date,a.id,JSON.stringify(b),reason,at,...Object.values(a),...Object.values(b)),
    db.prepare('DELETE FROM records WHERE id=? AND EXISTS(SELECT 1 FROM duplicate_archive WHERE event=?)').bind(b.id,event)
  ]);
  return event;
}

// ---------- Router ----------
async function api(req, env, url) {
  await ensureSchema(env);
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method;
  const body = method === 'POST' ? await req.json().catch(() => ({})) : {};
  if (path === '/api/ping') return json({ ok: true, t: now() });
  const codes = await secrets(env);
  const teacher = !!codes.teacher && safeEqual(req.headers.get('x-teacher-pass'), codes.teacher);

  // Mọi mã gõ sai (mật khẩu giáo viên, mã trợ giảng) đều tính chung cho mạng đó.
  const typed = [[req.headers.get('x-teacher-pass'), codes.teacher], [req.headers.get('x-ta-pin'), codes.ta], [path === '/api/teacher/login' ? body.pass : '', codes.teacher]];
  const wrong = typed.filter(([v, real]) => v && real && !safeEqual(v, real)).map(([v]) => v).join('\n');
  if ((codes.teacher || codes.ta) && await biKhoa(env.DB, req, codes.teacher || codes.ta, wrong)) return fail(BAO_KHOA, 429, { code: 'LOCKED' });

  if (path === '/api/teacher/login' && method === 'POST') {
    if (!codes.teacher) return fail('Chưa đặt mật khẩu giáo viên. Vào Cloudflare → Worker diemdanh → Settings → Variables and Secrets, thêm Secret tên TEACHER_PASS (không dùng lại mật khẩu mặc định cũ).', 401);
    return safeEqual(body.pass, codes.teacher) ? json({ ok: true }) : fail('Sai mật khẩu giáo viên', 401);
  }

  if (path.startsWith('/api/teacher/') && !teacher) return fail('Cần đăng nhập giáo viên', 401);
  if (!teacher && !codes.ta) return fail('Chưa có mã trợ giảng. Giáo viên đặt mã trong tab Giáo viên → Cài đặt.', 401, { code: 'TA_PIN_UNSET' });
  if (!teacher && !safeEqual(req.headers.get('x-ta-pin'), codes.ta)) return fail('Sai mã trợ giảng', 401, { code: 'TA_PIN_WRONG' });

  if (path === '/api/students' && method === 'GET') {
    const [st, settings] = await Promise.all([getStudents(env, url.searchParams.get('refresh') === '1', codes.trabai), getSettings(env)]);
    return json({ ok: true, ...st, settings, ...(teacher ? { setup: { taPin: !!codes.ta, trabaiPin: !!codes.trabai } } : {}) });
  }
  if (path === '/api/trabai' && method === 'GET') return json({ ok: true, ...(await getTraBai(env, url.searchParams.get('refresh') === '1', codes.trabai)) });

  // Trợ giảng: các bản ghi của 1 ngày
  if (path === '/api/day' && method === 'GET') {
    const date = url.searchParams.get('date');
    if (!isDate(date)) return fail('Ngày không hợp lệ');
    const { results } = await env.DB.prepare('SELECT * FROM records WHERE date = ? ORDER BY updated_at').bind(date).all();
    return json({ ok: true, records: results });
  }
  if (path === '/api/records' && method === 'POST') return json({ ok: true, results: await saveRecords(env, body.records, teacher) });
  if (path.startsWith('/api/records/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/records/'.length));
    const row = await env.DB.prepare('SELECT state FROM records WHERE id = ?').bind(id).first();
    if (!row) return json({ ok: true });
    if (!teacher && row.state !== 'draft') return fail('Bản này đã gửi giáo viên, chỉ giáo viên mới xóa được.', 403);
    await env.DB.prepare('DELETE FROM records WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  // Cuối ngày: gửi tất cả bản nháp của ngày cho giáo viên
  if (path === '/api/day/send' && method === 'POST') {
    if (!isDate(body.date)) return fail('Ngày không hợp lệ');
    const r = await env.DB.prepare("UPDATE records SET state = 'sent', updated_at = ? WHERE date = ? AND state = 'draft'").bind(now(), body.date).run();
    return json({ ok: true, count: r.meta.changes });
  }

  if(path==='/api/teacher/duplicates'){
    try {
      if(method==='GET')return json({ok:true,...await reviewDuplicates(env,url.searchParams.get('month'))});
      if(method==='POST')return json({ok:true,event:await archiveDuplicate(env,body)});
    } catch(e){return fail('Không thể đối chiếu. Kiểm tra hai phiếu, lý do và tải lại danh sách.',409)}
  }
  // ----- Giáo viên -----
  if (path === '/api/teacher/attention' && method === 'GET') {
    const vn = n => new Date(now() + 7 * 36e5 - n * 864e5).toISOString().slice(0, 10);
    const [rows, hide] = await env.DB.batch([
      env.DB.prepare('SELECT student, account_id, grade, date, status, att, hw, hw_status FROM records WHERE date > ? AND date <= ? ORDER BY date').bind(vn(60), vn(-1)),
      env.DB.prepare('SELECT name FROM students_extra WHERE hidden = 1')
    ]);
    return json({ ok: true, list: canChuY(rows.results, { today: vn(0), hidden: hide.results.map(x => x.name) }).slice(0, 60) });
  }
  if (path === '/api/teacher/month' && method === 'GET') {
    const month = url.searchParams.get('month');
    if (!isMonth(month)) return fail('Tháng không hợp lệ');
    const [recs, evals] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM records WHERE date LIKE ? ORDER BY date, student').bind(month + '-%'),
      env.DB.prepare('SELECT student, text FROM month_evals WHERE month = ?').bind(month)
    ]);
    return json({ ok: true, records: recs.results, evals: evals.results });
  }
  if (path === '/api/teacher/confirm' && method === 'POST') {
    const ids = (body.ids || []).map(x => str(x, 80)).filter(Boolean).slice(0, 500);
    if (!ids.length) return json({ ok: true, count: 0 });
    const res = await env.DB.batch(ids.map(id => env.DB.prepare("UPDATE records SET state = 'final', updated_at = ? WHERE id = ? AND state != 'final'").bind(now(), id)));
    return json({ ok: true, count: res.reduce((s, r) => s + r.meta.changes, 0) });
  }
  if (path === '/api/teacher/eval' && method === 'POST') {
    const month = str(body.month, 7), student = str(body.student, 120);
    if (!isMonth(month) || !student) return fail('Thiếu tháng hoặc học sinh');
    await env.DB.prepare('INSERT INTO month_evals (month, student, text, updated_at) VALUES (?,?,?,?) ON CONFLICT(month, student) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at')
      .bind(month, student, str(body.text, 4000), now()).run();
    return json({ ok: true });
  }
  if (path === '/api/teacher/evals' && method === 'POST') {
    const month = str(body.month, 7);
    const items = (body.items || []).map(x => ({ student: str(x && x.student, 120), text: str(x && x.text, 4000) })).filter(x => x.student).slice(0, 300);
    if (!isMonth(month)) return fail('Tháng không hợp lệ');
    if (items.length) await env.DB.batch(items.map(x => env.DB.prepare('INSERT INTO month_evals (month, student, text, updated_at) VALUES (?,?,?,?) ON CONFLICT(month, student) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at').bind(month, x.student, x.text, now())));
    return json({ ok: true, count: items.length });
  }
  // Học sinh: thêm tay / sửa lớp, lưu ý / ẩn
  if (path === '/api/teacher/student' && method === 'POST') {
    const name = str(body.name, 120).replace(/\s+/g, ' ');
    if (!name) return fail('Thiếu tên học sinh');
    const k = key(name), old = await env.DB.prepare('SELECT * FROM students_extra WHERE k = ?').bind(k).first();
    const v = {
      grade: body.grade != null ? str(body.grade, 60) : (old ? old.grade : ''),
      reminder: body.reminder != null ? str(body.reminder, 400) : (old ? old.reminder : ''),
      manual: body.manual != null ? (body.manual ? 1 : 0) : (old ? old.manual : 0),
      hidden: body.hidden != null ? (body.hidden ? 1 : 0) : (old ? old.hidden : 0)
    };
    await env.DB.prepare(`INSERT INTO students_extra (k, name, grade, reminder, manual, hidden, updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(k) DO UPDATE SET name=excluded.name, grade=excluded.grade, reminder=excluded.reminder, manual=excluded.manual, hidden=excluded.hidden, updated_at=excluded.updated_at`)
      .bind(k, name, v.grade, v.reminder, v.manual, v.hidden, now()).run();
    return json({ ok: true });
  }
  if (path === '/api/teacher/settings' && method === 'POST') {
    const newPass = str(body.newPass, 60), taPin = str(body.taPin, 60), trabaiPin = str(body.trabaiPin, 60);
    for (const [v, name] of [[newPass, 'Mật khẩu mới'], [taPin, 'Mã trợ giảng']]) {
      if (v && v.length < 4) return fail(name + ' cần ít nhất 4 ký tự');
      if (v === LEAKED_PASS) return fail(name + ' này từng bị lộ công khai, hãy chọn mã khác');
    }
    const cur = await getSettings(env);
    const slots = Array.isArray(body.slots) ? body.slots.map(s => str(s, 60)).filter(Boolean).slice(0, 30) : cur.slots;
    const next = { slots, teacherName: body.teacherName != null ? str(body.teacherName, 80) : cur.teacherName, school: body.school != null ? str(body.school, 80) : cur.school };
    await metaSet(env, 'settings', JSON.stringify(next));
    if (newPass) await metaSet(env, 'teacher_pass', newPass);
    if (taPin) await metaSet(env, 'ta_pin', taPin);
    if (trabaiPin) await metaSet(env, 'trabai_pin', trabaiPin);
    return json({ ok: true, settings: next, passChanged: !!newPass, setup: { taPin: !!(taPin || codes.ta), trabaiPin: !!(trabaiPin || codes.trabai) } });
  }
  if (path === '/api/teacher/import-legacy' && method === 'POST') return json({ ok: true, ...(await importLegacy(env)) });
  return fail('Không có chức năng này', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); }
      catch (e) { return fail('Lỗi máy chủ: ' + (e && e.message || e), 500); }
    }
    if (url.pathname === '/app' || url.pathname === '/app.apk') return Response.redirect(APK_URL, 302);
    return env.ASSETS.fetch(req);
  }
};
