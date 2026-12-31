/* ĐIỂM DANH – Ms. Nghi English
 * Quy trình: Trợ giảng điểm danh + đánh giá theo ngày (tự lưu, nháp) -> cuối ngày "Gửi giáo viên"
 * -> Giáo viên duyệt / xác nhận -> tổng hợp theo học sinh, theo tháng -> gửi phụ huynh (Zalo / in / Excel).
 * Chạy được trên trình duyệt và trong app Android (window.AndroidApp: in, chia sẻ, lưu file, giọng nói).
 */
'use strict';
const APP = window.AndroidApp || null;
const STATUS = { present: 'Có mặt', late: 'Đi trễ', excused: 'Vắng phép', absent: 'Vắng' };
const STATUS_ICON = { present: '✅ Có mặt', late: '⏰ Đi trễ', excused: '📩 Vắng có phép', absent: '❌ Vắng' };
const HWS = { done: '✅ Nộp đủ', inclass: '✍️ Làm tại lớp', partial: '⚠️ Nộp thiếu', none: '🚫 Chưa làm' };
const STATE = { draft: ['📝 Nháp', 'p-draft'], sent: ['📨 Đã gửi GV', 'p-sent'], final: ['🔒 GV đã xác nhận', 'p-final'] };
const PRESETS = {
  good: ['🌟 Học tốt', { att: 10, hw: 10, hw_status: 'done' }, 'Con học tốt, tập trung và hoàn thành bài đầy đủ.'],
  ok: ['👍 Khá', { att: 8, hw: 8 }, 'Con học khá, cần cẩn thận hơn khi làm bài.'],
  try: ['💪 Cần cố gắng', { att: 6, hw: 6 }, 'Con cần cố gắng hơn và ôn bài ở nhà nhiều hơn.'],
  focus: ['🙈 Mất tập trung', { att: 5 }, 'Con còn mất tập trung, hay nói chuyện riêng trong giờ.'],
  vocab: ['📚 Chưa thuộc từ', { hw: 5 }, 'Con chưa thuộc từ vựng của bài.', 'Học lại từ vựng bài hôm nay.']
};
const TAGS = ['Ngoan, tập trung nghe giảng.', 'Đã trả bài trên Web Trả Bài.', 'Cần ôn lại các từ làm sai.', 'Cần làm bù bài tập ở nhà.', 'Phát âm tốt.', 'Hăng hái phát biểu.'];

const $ = id => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const fold = s => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const pad = n => String(n).padStart(2, '0');
const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const todayISO = () => isoOf(new Date());
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return isoOf(new Date(y, m - 1, d + n)); };
const vnDate = s => s ? s.split('-').reverse().join('/') : '';
const shortDate = s => { const [y, m, d] = String(s).split('-'); const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(+y, m - 1, +d).getDay()]; return `${wd}, ${d}/${m}`; };
const gradeNum = g => { const m = String(g || '').match(/\d+/); return m ? +m[0] : 999; };
const byGrade = (a, b) => gradeNum(a.grade) - gradeNum(b.grade) || String(a.grade).localeCompare(String(b.grade), 'vi') || (a.name || a.student).localeCompare(b.name || b.student, 'vi');
const isAbsent = r => r.status === 'excused' || r.status === 'absent';
const needsScore = r => !isAbsent(r) && (r.att == null || r.hw == null);
const newId = () => 'R_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_' + Math.random().toString(36).slice(2));
const uniq = arr => { const s = new Set(); return arr.map(x => String(x || '').trim()).filter(x => x && !s.has(norm(x)) && s.add(norm(x))); };
const sc = n => n == null ? '–' : (Math.round(n * 10) / 10).toLocaleString('vi-VN');
const cap = s => { s = String(s || '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : ''; };
const dot = s => { s = cap(s); return s && !/[.!?…]$/.test(s) ? s + '.' : s; };
const word = n => n == null ? '' : n >= 9 ? 'rất tốt' : n >= 8 ? 'tốt' : n >= 6.5 ? 'khá' : n >= 5 ? 'trung bình' : 'cần cố gắng nhiều hơn';
const wordCap = n => cap(word(n)) || 'Chưa chấm';
const initials = n => { const w = String(n || '?').trim().split(/\s+/); return (w[w.length - 1][0] || '?').toUpperCase(); };
const COLORS = ['#0f766e', '#0369a1', '#7c3aed', '#be185d', '#b45309', '#15803d', '#4338ca', '#c2410c'];
const colorOf = n => { let h = 0; for (const c of norm(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };

let toastT;
function toast(m, ms) { const t = $('toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms || 2800); }
function setSync(t, level) { const s = $('sync'); s.textContent = t; s.className = level || ''; }
function ask(title, msg, yes, danger) {
  const d = $('dlg');
  if (!d.showModal) return Promise.resolve(confirm(title + '\n' + (msg || '')));
  $('dlgT').textContent = title; $('dlgM').textContent = msg || ''; $('dlgYes').textContent = yes || 'Đồng ý';
  $('dlgYes').className = danger ? 'btn-del' : 'btn-pri';
  return new Promise(res => {
    const done = v => { d.close(); $('dlgYes').onclick = $('dlgNo').onclick = null; res(v); };
    $('dlgYes').onclick = () => done(true); $('dlgNo').onclick = () => done(false);
    d.oncancel = e => { e.preventDefault(); done(false); };
    d.showModal();
  });
}
function copyText(t) {
  if (APP && APP.copy) { APP.copy(t); return Promise.resolve(); }
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  return new Promise((ok, no) => {
    const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.appendChild(a); a.select(); const r = document.execCommand('copy'); a.remove(); r ? ok() : no();
  });
}

// ---------------- gọi máy chủ ----------------
let teacherPass = sessionStorage.getItem('dd_tpass') || '';
// Hỏi mã trợ giảng một lần cho mọi yêu cầu đang chờ. Bấm Hủy thì thôi hỏi tới khi bấm Đồng bộ.
let taPinSkipped = false;
function askTaPin(used) {
  if (LS.get('dd_tapin', '') !== used) return true;   // yêu cầu khác vừa nhập mã mới
  if (taPinSkipped) return false;
  const p = (prompt(used ? 'Mã trợ giảng chưa đúng hoặc đã đổi. Nhập lại:' : 'Nhập mã trợ giảng:') || '').trim();
  if (!p) { taPinSkipped = true; return false; }
  LS.set('dd_tapin', p); return true;
}
async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (teacherPass) headers['x-teacher-pass'] = teacherPass;
  const pin = LS.get('dd_tapin', ''); if (pin) headers['x-ta-pin'] = pin;
  let res;
  try { res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' }); }
  catch (e) { throw new Error('Mất kết nối mạng'); }
  const data = await res.json().catch(() => ({ ok: false, message: 'Máy chủ trả lời lạ (' + res.status + ')' }));
  if (res.status === 401 && data.code === 'TA_PIN_WRONG' && askTaPin(pin)) return api(path, opts);
  if (res.status === 401 && !data.code && /giáo viên/.test(data.message || '') && teacherPass) { teacherLogout(); toast('Mật khẩu giáo viên đã đổi – hãy đăng nhập lại.'); }
  if (!res.ok || data.ok === false) throw new Error(data.message || ('Lỗi ' + res.status));
  return data;
}

// ---------------- học sinh, cài đặt, Web Trả Bài ----------------
let students = LS.get('dd_students', []), hiddenStudents = [];
let setup = null;   // đã đặt mã nào chưa (chỉ giáo viên nhận được)
let settings = LS.get('dd_settings', { slots: [], teacherName: 'Ms. Nghi', school: 'MS. NGHI ENGLISH' });
let trabai = LS.get('dd_trabai', { lessons: [], progress: {}, reminders: {} });
async function loadStudents(refresh) {
  try {
    const d = await api('/api/students' + (refresh ? '?refresh=1' : ''));
    if (d.students && d.students.length) { students = d.students; LS.set('dd_students', students); }
    hiddenStudents = d.hidden || [];
    if (d.setup) { setup = d.setup; renderSetupNotes(); }
    if (d.settings) { settings = d.settings; LS.set('dd_settings', settings); }
    if (d.warning) toast(d.warning, 4000); else if (refresh) toast('Đã cập nhật ' + students.length + ' học sinh.');
  } catch (e) { toast('Chưa tải được danh sách học sinh: ' + e.message); }
  buildLists(); renderTiles(); renderShift();
  if (curTab === 'teacher' && tSub.cur === 'students') renderStudentAdmin();
}
async function loadTraBai(refresh) {
  try {
    const d = await api('/api/trabai' + (refresh ? '?refresh=1' : ''));
    trabai = { lessons: d.lessons || [], progress: d.progress || {}, reminders: d.reminders || {} };
    LS.set('dd_trabai', trabai);
    if (d.warning && refresh) toast(d.warning, 4000);
    buildLists();
    if (curTab === 'ta') document.querySelectorAll('#dayList .stu.open').forEach(el => rerenderCard(el.dataset.id));
  } catch (e) { if (refresh) toast('Chưa lấy được điểm Trả Bài: ' + e.message); }
}
const gradeKey = g => 'L' + fold(g).replace(/[^a-z0-9]/g, '');
function buildLists() {
  const grades = [...new Set(students.map(s => s.grade))].sort((a, b) => gradeNum(a) - gradeNum(b) || a.localeCompare(b, 'vi'));
  [['clsSel', LS.get('dd_cls', 'ALL')], ['tCls', 'ALL'], ['jCls', '']].forEach(([id, def]) => {
    if (id==='tCls' && month.loaded && tSub.cur==='month') return;
    const el = $(id), cur = el.value || def;
    el.innerHTML = (id === 'jCls' ? '<option value="">Tất cả các lớp</option>' : '<option value="ALL">Tất cả các lớp</option>') + grades.map(g => `<option>${esc(g)}</option>`).join('');
    el.value = grades.includes(cur) ? cur : (id === 'jCls' ? '' : 'ALL');
  });
  $('gradeList').innerHTML = grades.map(g => `<option value="${esc(g)}">`).join('');
  $('slotList').innerHTML = (settings.slots || []).map(s => `<option value="${esc(s)}">`).join('');
  // danh sách bài học trên Web Trả Bài theo từng lớp (gợi ý khi gõ ô "Bài học")
  const by = {};
  trabai.lessons.forEach(l => { (by[gradeKey(l.grade)] = by[gradeKey(l.grade)] || []).push(l); });
  let box = $('lessonLists'); if (!box) { box = document.createElement('div'); box.id = 'lessonLists'; box.hidden = true; document.body.appendChild(box); }
  box.innerHTML = Object.entries(by).map(([k, ls]) => `<datalist id="${k}">${ls.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 60)
    .map(l => `<option value="${esc(l.label)}">${l.kind === 'exam' ? 'Đề thi' : 'Từ vựng'}${l.date ? ' · ' + esc(vnDate(l.date)) : ''}</option>`).join('')}</datalist>`).join('');
}
const stuOf = name => students.find(s => norm(s.name) === norm(name));
const reminderOf = name => { const s = stuOf(name); return (s && s.reminder) || trabai.reminders[norm(name)] || ''; };

// điểm trên Web Trả Bài
const toISO = d => { d = String(d || '').trim(); let m = d.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : ''; };
function findSub(r) {
  const subs = (trabai.progress[norm(r.student)] || []).filter(s => s.total > 0);
  if (!subs.length) return null;
  const L = fold(r.lesson), sameDay = s => toISO(s.date) === r.date;
  let c = L ? subs.filter(s => { const x = fold(s.lesson); return x && (x.includes(L) || L.includes(x)); }) : [];
  if (!c.length) c = subs.filter(sameDay);
  if (!c.length && !L) c = subs.filter(s => toISO(s.date) <= r.date);
  if (!c.length) return null;
  return c.filter(sameDay).pop() || c[c.length - 1];
}
const subText = s => `${s.lesson}${s.part && !/trả bài/i.test(s.part) ? ' (' + s.part + ')' : ''}: ${s.score}/${s.total} câu đúng${s.wrong ? ' · Từ sai: ' + s.wrong : ''}`;
function applyTraBai(r) {
  const s = findSub(r); if (!s) return false;
  r.hw = s.s10; r.trabai = subText(s);
  if (!r.lesson) r.lesson = s.lesson;
  if (!r.hw_status) r.hw_status = 'done';
  if (s.wrong && !/từ sai/i.test(r.todo || '')) r.todo = ((r.todo || '').trim() ? r.todo.trim() + ' ' : '') + 'Ôn lại các từ sai: ' + s.wrong + '.';
  return true;
}

// ---------------- dữ liệu ngày & hàng đợi lưu ----------------
let recs = {};                                // id -> bản ghi đang hiển thị
let pending = LS.get('dd_pending_v1', {});   // id -> bản ghi chưa lên máy chủ
let loadedDate = '', curTab = 'ta';
const openIds = new Set();
const dayRecs = () => Object.values(recs).filter(r => r.date === $('taDate').value).sort((a, b) => (a.created || 0) - (b.created || 0) || a.student.localeCompare(b.student, 'vi'));

let dayRequest = 0;
async function loadDay(date, target) {
  const request = ++dayRequest;   // bấm đổi ngày nhanh: bỏ câu trả lời của ngày cũ
  setSync('Đang tải ngày ' + vnDate(date) + '…', 'warn');
  try {
    const d = await api('/api/day?date=' + date);
    if (request !== dayRequest) return;
    recs = {};
    d.records.forEach((r, i) => { r.created = i; recs[r.id] = r; });
    Object.values(pending).forEach(p => { if (p.date === date && !(recs[p.id] && recs[p.id].state === 'final' && !teacherPass)) recs[p.id] = Object.assign({}, recs[p.id], p); });
    setSync(Object.keys(pending).length ? 'Còn bản chưa lưu' : 'Đã đồng bộ', Object.keys(pending).length ? 'warn' : '');
  } catch (e) {
    if (request !== dayRequest) return;
    setSync('Không tải được – đang dùng dữ liệu trên máy', 'err');
    recs = {}; Object.values(pending).forEach(p => { if (p.date === date) recs[p.id] = p; });
  }
  if (loadedDate !== date + target) { openIds.clear(); loadedDate = date + target; }
  target === 'teacher' ? renderTeacherDay() : renderDay();
}

function queueSave(r) {
  r.updated_at = Date.now();
  pending[r.id] = Object.assign({}, r);
  LS.set('dd_pending_v1', pending) || toast('Bộ nhớ đầy – đừng đóng trang tới khi lưu xong.');
  updateBar();
  clearTimeout(queueSave.t); queueSave.t = setTimeout(flush, 700);
}
let flushing = false, flushErr = '';
async function flush() {
  const ids = Object.keys(pending);
  if (flushing || !ids.length) { updateBar(); return; }
  flushing = true; setSync('Đang lưu ' + ids.length + ' bản…', 'warn');
  const sent = {}; ids.forEach(id => sent[id] = JSON.stringify(pending[id]));
  let dupReload = false;
  try {
    const d = await api('/api/records', { method: 'POST', body: { records: ids.map(id => pending[id]) } });
    flushErr = '';
    d.results.forEach(x => {
      if (x.ok || x.locked) { if (JSON.stringify(pending[x.id]) === sent[x.id]) delete pending[x.id]; }
      if (x.ok && recs[x.id]) recs[x.id].state = x.state;
      if (x.locked) toast(x.message);
      if (x.duplicate) {
        if (JSON.stringify(pending[x.id]) !== sent[x.id]) return;
        // Keep the local version available for comparison, even after reloading.
        if (!LS.set('dd_conflict_' + x.id, pending[x.id])) {
          flushErr = 'Không thể lưu bản xung đột. Hãy sao chép nội dung trước khi đóng trang.';
          toast(flushErr); return;
        }
        delete pending[x.id]; delete recs[x.id]; dupReload = true;
        toast(x.message + ' Đã giữ bản nhập trên máy.');
      }
      if (!x.ok && !x.locked && !x.duplicate) flushErr = x.message;
    });
    LS.set('dd_pending_v1', pending);
    setSync(Object.keys(pending).length ? 'Còn bản chưa lưu' : 'Đã lưu lên máy chủ', Object.keys(pending).length ? 'warn' : '');
  } catch (e) { flushErr = e.message; setSync('Chưa lưu được – sẽ tự thử lại', 'err'); }
  flushing = false; updateBar(); refreshStateBadges();
  if (dupReload) loadDay(curTab === 'teacher' ? $('tDate').value : $('taDate').value, curTab === 'teacher' ? 'teacher' : 'ta');
  if (Object.keys(pending).length && !flushErr) setTimeout(flush, 300);
}
setInterval(flush, 15000);
addEventListener('online', () => { flush(); syncAll(true); });
addEventListener('beforeunload', e => { if (Object.keys(pending).length) { e.preventDefault(); e.returnValue = ''; } });

function conflictKeys() {
  try { return Object.keys(localStorage).filter(k => k.startsWith('dd_conflict_')); }
  catch { return []; }
}
function exportConflicts() {
  const data = conflictKeys().map(k => LS.get(k, null)).filter(Boolean);
  if (!data.length) return toast('Không có bản trùng.');
  const name = 'DoiChieu_' + todayISO() + '.json';
  const text = JSON.stringify(data,null,2);
  if (APP && APP.saveFile) return APP.saveFile(name,'application/json',text);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text],{type:'application/json'}));
  a.download = name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function updateBar() {
  $('conflicts').hidden = !conflictKeys().length;
  const n = Object.keys(pending).length;
  $('pend').classList.toggle('hidden', !n);
  $('pendTxt').textContent = `⚠️ ${n} bản chưa lên máy chủ – đang giữ trên máy này và tự gửi lại.` + (flushErr ? ' Lý do: ' + flushErr : '');
  const list = dayRecs(), drafts = list.filter(r => r.state === 'draft').length, sentN = list.length - drafts;
  const noEval = list.filter(needsScore).length;
  $('barInfo').innerHTML = list.length ? `${list.length} em · ${drafts} nháp${sentN ? ' · ' + sentN + ' đã gửi' : ''}${noEval ? `<br><span style="color:var(--warn)">${noEval} em chưa chấm điểm</span>` : ''}` : 'Chưa điểm danh em nào';
  $('btnSend').disabled = !drafts;
  $('dayInfo').textContent = list.length ? '· ' + list.length + ' em' : '';
  updateKpis();
}

// ---------------- ca dạy ----------------
function renderShift() {
  const ta = $('taName').value.trim(), d = $('taDate').value, slot = $('taSlot').value.trim();
  $('shiftTxt').textContent = `${ta || 'Chưa nhập tên trợ giảng'} · ${shortDate(d)}${d === todayISO() ? ' (hôm nay)' : ''} · ${slot || 'chưa chọn giờ'}`;
}
function toggleShift(force) { const f = $('shiftForm'); const show = force == null ? f.classList.contains('hidden') : force; f.classList.toggle('hidden', !show); $('shiftSum').classList.toggle('hidden', show); if (!show) renderShift(); }
function shiftDay(n) { $('taDate').value = addDays($('taDate').value || todayISO(), n); onTaDate(); }
function onTaDate() { renderShift(); loadDay($('taDate').value, 'ta'); }
function slotNow() {
  const d = new Date(), mins = d.getHours() * 60 + d.getMinutes();
  const toM = s => { const m = String(s).match(/(\d{1,2})[:h](\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const hit = (settings.slots || []).find(s => { const a = toM(s), b = toM(String(s).split('-')[1] || ''); return a != null && (b != null ? mins >= a - 30 && mins <= b : Math.abs(mins - a) <= 45); });
  const end = mins + 90;
  $('taSlot').value = hit || `${pad(d.getHours())}:${pad(d.getMinutes())} - ${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)}`;
  onSlotChange();
}
function onSlotChange() {
  const v = $('taSlot').value.trim(); LS.set('dd_slot', v); renderShift();
  dayRecs().filter(r => r.state !== 'final' && !r.slot).forEach(r => { r.slot = v; queueSave(r); });
}
function onTaName() {
  const v = $('taName').value.trim(); LS.set('dd_ta', v); renderShift();
  dayRecs().filter(r => r.state === 'draft' && !r.ta).forEach(r => { r.ta = v; queueSave(r); });
}

// ---------------- lưới điểm danh ----------------
let rosterFilter = 'all';
function rosterList() {
  const cls = $('clsSel').value, q = fold($('stuSearch').value);
  return students.filter(s => (cls === 'ALL' || s.grade === cls) && (!q || fold(s.name).includes(q))).sort(byGrade);
}
function renderTiles() {
  const cls = $('clsSel').value, inDay = new Map(dayRecs().map(r => [norm(r.student), r]));
  const all = rosterList();
  const list = all.filter(s => rosterFilter === 'all' || (rosterFilter === 'done') === inDay.has(norm(s.name)));
  const missing = all.filter(s => !inDay.has(norm(s.name)));
  $('btnAllPresent').textContent = missing.length ? `✓ ${missing.length} em còn lại có mặt` : '✓ Đã điểm danh hết';
  $('btnAllPresent').disabled = !missing.length;
  const ic = { present: '✅', late: '⏰', excused: '📩', absent: '❌' };
  $('stuTiles').innerHTML = list.length ? list.map(s => {
    const r = inDay.get(norm(s.name));
    return `<button class="tile ${r ? r.status : ''}" data-name="${esc(s.name)}" data-grade="${esc(s.grade)}">${r ? `<span class="st">${ic[r.status]}</span>` : ''}${esc(s.name)}<small>${cls === 'ALL' ? esc(s.grade) : (r ? STATUS[r.status] : 'Chưa điểm danh')}</small></button>`;
  }).join('') : `<div class="empty" style="grid-column:1/-1"><span class="ic">🔍</span>${students.length ? (rosterFilter === 'missing' ? 'Đã điểm danh hết các em trong lớp này.' : 'Không có học sinh khớp.') : 'Chưa có danh sách học sinh. <a href="#" onclick="loadStudents(true);return false">Tải lại</a>'}</div>`;
  updateKpis();
}
function updateKpis() {
  const all = rosterList(), set = new Set(all.map(s => norm(s.name)));
  const list = dayRecs().filter(r => $('clsSel').value === 'ALL' || set.has(norm(r.student)));
  const present = list.filter(r => !isAbsent(r)).length, absent = list.length - present, missing = Math.max(0, all.length - list.filter(r => set.has(norm(r.student))).length);
  $('kPresent').textContent = present; $('kAbsent').textContent = absent; $('kMissing').textContent = missing;
  const tot = all.length || 1, done = all.length - missing;
  $('progDay').style.width = (done / tot * 100) + '%';
  $('progDayTxt').textContent = all.length ? `${done}/${all.length}` : '';
}
function addStudent(name, grade, quiet) {
  const ex = dayRecs().find(r => norm(r.student) === norm(name));
  if (ex) { openIds.add(ex.id); rerenderCard(ex.id); scrollToCard(ex.id); return; }
  const r = { id: newId(), date: $('taDate').value, student: name, accountId: stuOf(name)?.accountId || '', grade, ta: $('taName').value.trim(), slot: $('taSlot').value.trim(), status: 'present', att: null, hw: null, hw_status: '', lesson: '', note: '', todo: '', trabai: '', teacher_note: '', state: 'draft', created: Date.now() };
  recs[r.id] = r; queueSave(r);
  if (!quiet) { renderDay(); toast('✅ ' + name + ' có mặt'); }
  return r;
}
async function markAllPresent() {
  const inDay = new Set(dayRecs().map(r => norm(r.student)));
  const missing = rosterList().filter(s => !inDay.has(norm(s.name)));
  if (!missing.length) return;
  if (!await ask(`Ghi có mặt cho ${missing.length} em?`, missing.map(s => s.name).join(', ') + '\n\nEm nào vắng thì đổi lại trong phiếu bên dưới.', 'Ghi có mặt')) return;
  missing.forEach(s => addStudent(s.name, s.grade, true));
  renderDay(); toast(`Đã ghi có mặt ${missing.length} em.`);
}
function scrollToCard(id) { setTimeout(() => { const el = document.querySelector(`.stu[data-id="${CSS.escape(id)}"]`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30); }

// ---------------- phiếu từng học sinh ----------------
function nums(r, f, lock) {
  return `<div class="nums">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button data-act="${f}" data-v="${n}" class="${r[f] === n ? 'on' : ''} ${n < 5 ? 'vlo' : n < 7 ? 'lo' : ''}" ${lock ? 'disabled' : ''}>${n}</button>`).join('')}</div>`;
}
function headPills(r, teacher) {
  const st = STATE[r.state] || STATE.draft, p = [];
  p.push(`<span class="pill p-${r.status}">${STATUS[r.status]}</span>`);
  if (!isAbsent(r)) {
    if (r.att != null) p.push(`<span class="pill">🙂 ${r.att}</span>`);
    if (r.hw != null) p.push(`<span class="pill">📚 ${r.hw}</span>`);
    if (needsScore(r)) p.push('<span class="pill p-todo">Chưa chấm</span>');
  }
  p.push(`<span class="pill ${st[1]}">${st[0]}</span>`);
  if (pending[r.id]) p.push('<span class="pill p-wait">chưa lưu</span>');
  if (teacher && r.ta) p.push(`<span class="pill">TG: ${esc(r.ta)}</span>`);
  return p.join('');
}
function cardHTML(r, teacher) {
  const lock = r.state === 'final' && !teacher, dis = lock ? 'disabled' : '', absent = isAbsent(r), open = openIds.has(r.id);
  const rem = reminderOf(r.student), sub = !absent && findSub(r);
  const mic = f => lock ? '' : `<button class="mic" data-act="mic" data-for="${f}">🎤 Nói</button>`;
  return `<div class="stu ${r.state} ${open ? 'open' : ''}" data-id="${esc(r.id)}">
    <div class="stu-hd" data-act="toggle">
      <div class="av" style="background:${colorOf(r.student)}">${esc(initials(r.student))}</div>
      <div class="nm"><b>${esc(r.student)} <span class="muted" style="font-weight:600">${esc(r.grade)}</span></b><div class="pills" data-pills>${headPills(r, teacher)}</div></div>
      <span class="chev">⌄</span>
    </div>
    <div class="stu-bd">${open ? `
      ${rem ? `<div class="remind">📌 <b>Lưu ý của giáo viên:</b> ${esc(rem)}</div>` : ''}
      <div class="sec"><span class="lbl">Đi học</span><div class="sbtn">${Object.keys(STATUS).map(k => `<button data-act="status" data-v="${k}" class="${r.status === k ? 'on' : ''} ${k === 'late' ? 'warn' : k !== 'present' ? 'bad' : ''}" ${dis}>${STATUS_ICON[k]}</button>`).join('')}</div></div>
      <div class="sec g2">
        <div><label>Giờ học</label><input data-f="slot" aria-label="Giờ học" list="slotList" value="${esc(r.slot)}" ${dis}></div>
        <div><label>Bài học</label><input data-f="lesson" list="${gradeKey(r.grade)}" value="${esc(r.lesson)}" placeholder="Chọn hoặc gõ tên bài" ${dis}></div>
      </div>
      <div class="${absent ? 'hidden' : ''}">
        <div class="sec tb-box"><span>${r.trabai ? '🔗 <b>Trả Bài:</b> ' + esc(r.trabai) : sub ? '🔗 Web Trả Bài: <b>' + esc(sub.lesson) + '</b> – ' + sub.score + '/' + sub.total + ' câu đúng' + (toISO(sub.date) ? ' (' + esc(vnDate(toISO(sub.date))) + ')' : '') : '🔗 Chưa thấy bài nộp trên Web Trả Bài' + (r.lesson ? ' cho bài này' : '') + '.'}</span>${!lock && sub ? '<button data-act="tb">⚡ Lấy điểm</button>' : ''}</div>
        ${lock ? '' : `<div class="sec"><span class="lbl">Chọn nhanh</span><div class="chips">${Object.entries(PRESETS).map(([k, p]) => `<button class="chip" data-act="preset" data-v="${k}">${p[0]}</button>`).join('')}</div></div>`}
        <div class="sec"><div class="score-h"><span class="lbl">Thái độ & tập trung</span><span class="big">${r.att == null ? '–' : r.att + '/10'}</span></div>${nums(r, 'att', lock)}</div>
        <div class="sec"><div class="score-h"><span class="lbl">Bài tập / từ vựng</span><span class="big">${r.hw == null ? '–' : r.hw + '/10'}</span></div>${nums(r, 'hw', lock)}
          <div class="sbtn" style="margin-top:6px">${Object.entries(HWS).map(([k, v]) => `<button class="btn-sm ${r.hw_status === k ? 'on' : ''} ${k === 'none' ? 'bad' : k === 'partial' ? 'warn' : ''}" data-act="hws" data-v="${k}" ${dis}>${v}</button>`).join('')}</div></div>
        <div class="sec"><label>Nhận xét hôm nay</label>
          ${lock ? '' : `<div class="chips" style="margin-bottom:6px">${TAGS.map(t => `<button class="chip" data-act="tag" data-v="${esc(t)}">+ ${esc(t.replace(/\.$/, ''))}</button>`).join('')}</div>`}
          <div class="note-box">${mic('note')}<textarea data-f="note" rows="3" ${dis} placeholder="Hôm nay con…">${esc(r.note)}</textarea></div></div>
        <div class="sec"><label>Dặn dò – con cần học gì</label><div class="note-box">${mic('todo')}<textarea data-f="todo" rows="2" ${dis} placeholder="VD: Học lại 10 từ sai, làm bài trang 15…">${esc(r.todo)}</textarea></div></div>
      </div>
      ${teacher ? `<div class="sec"><label>Ghi chú của giáo viên</label><div class="note-box">${mic('teacher_note')}<textarea data-f="teacher_note" aria-label="Ghi chú của giáo viên" rows="2">${esc(r.teacher_note)}</textarea></div></div>`
        : (r.teacher_note ? `<div class="tnote">👩‍🏫 <b>Giáo viên:</b> ${esc(r.teacher_note)}</div>` : '')}
      <div class="stu-ft"><span class="muted">${lock ? '🔒 Giáo viên đã xác nhận – không sửa được.' : 'Tự lưu khi nhập.'}</span>
        ${(teacher || r.state === 'draft') ? '<button class="btn-sm btn-del" data-act="del">🗑 Xóa</button>' : ''}</div>` : ''}
    </div>
  </div>`;
}
function renderDay() {
  const list = dayRecs();
  if (list.length && !openIds.size) { const first = list.find(needsScore); if (first) openIds.add(first.id); }
  $('dayList').innerHTML = list.length ? list.map(r => cardHTML(r, false)).join('')
    : '<div class="card empty"><span class="ic">🗒️</span>Chưa có học sinh nào trong buổi này.<br>Bấm tên học sinh ở phần <b>Điểm danh</b> để bắt đầu.</div>';
  renderTiles(); updateBar(); updateOpenAllBtn();
}
function rerenderCard(id) {
  const el = document.querySelector(`.stu[data-id="${CSS.escape(id)}"]`), r = recs[id];
  if (!el || !r) return;
  el.outerHTML = cardHTML(r, !!el.closest('#teacher'));
}
function refreshHead(id) {
  const el = document.querySelector(`.stu[data-id="${CSS.escape(id)}"]`), r = recs[id];
  if (el && r) { el.querySelector('[data-pills]').innerHTML = headPills(r, !!el.closest('#teacher')); el.className = `stu ${r.state} ${openIds.has(id) ? 'open' : ''}`; }
}
function refreshStateBadges() { document.querySelectorAll('.stu[data-id]').forEach(el => refreshHead(el.dataset.id)); }
function openAll(listId) {
  const box = $(listId || 'dayList'), ids = [...box.querySelectorAll('.stu[data-id]')].map(e => e.dataset.id);
  const anyClosed = ids.some(id => !openIds.has(id));
  ids.forEach(id => anyClosed ? openIds.add(id) : openIds.delete(id));
  ids.forEach(rerenderCard); updateOpenAllBtn();
}
function updateOpenAllBtn() { const ids = [...document.querySelectorAll('#dayList .stu[data-id]')].map(e => e.dataset.id); $('btnOpenAll').textContent = ids.length && ids.every(id => openIds.has(id)) ? 'Thu gọn hết' : 'Mở hết'; }

function onCardInput(ev) {
  const card = ev.target.closest('.stu[data-id]'); if (!card) return;
  const r = recs[card.dataset.id], f = ev.target.dataset.f; if (!r || !f) return;
  r[f] = ev.target.value;
  queueSave(r); refreshHead(r.id);
}
async function onCardClick(ev) {
  const btn = ev.target.closest('[data-act]'); if (!btn) return;
  const card = btn.closest('.stu[data-id]'), r = card && recs[card.dataset.id]; if (!r) return;
  const act = btn.dataset.act, v = btn.dataset.v, teacherView = !!btn.closest('#teacher');
  if (act === 'toggle') {
    if (ev.target.closest('button') && ev.target.closest('button') !== btn) return;
    openIds.has(r.id) ? openIds.delete(r.id) : openIds.add(r.id);
    rerenderCard(r.id); if (!teacherView) updateOpenAllBtn(); return;
  }
  if (act === 'mic') return toggleMic(btn, card.querySelector(`[data-f="${btn.dataset.for}"]`));
  if (act === 'del') {
    if (!await ask('Xóa ' + r.student + '?', 'Bỏ em này khỏi buổi ' + vnDate(r.date) + '.', 'Xóa', true)) return;
    try {
      await api('/api/records/' + encodeURIComponent(r.id), { method: 'DELETE' });
      delete pending[r.id]; LS.set('dd_pending_v1', pending); delete recs[r.id];
      teacherView ? renderTeacherDay() : renderDay(); toast('Đã xóa ' + r.student);
    } catch (e) { toast(e.message); }
    return;
  }
  if (r.state === 'final' && !teacherView) return;
  if (act === 'status') r.status = v;
  else if (act === 'att' || act === 'hw') r[act] = r[act] === +v ? null : +v;
  else if (act === 'hws') r.hw_status = r.hw_status === v ? '' : v;
  else if (act === 'preset') {
    const p = PRESETS[v]; Object.assign(r, p[1]);
    if (!norm(r.note).includes(norm(p[2]))) r.note = ((r.note || '').trim() ? r.note.trim() + ' ' : '') + p[2];
    if (p[3] && !norm(r.todo).includes(norm(p[3]))) r.todo = ((r.todo || '').trim() ? r.todo.trim() + ' ' : '') + p[3];
  } else if (act === 'tag') { if (!norm(r.note).includes(norm(v))) r.note = ((r.note || '').trim() ? r.note.trim() + ' ' : '') + v; }
  else if (act === 'tb') { if (applyTraBai(r)) toast('Đã lấy điểm Trả Bài: ' + r.hw + '/10'); }
  else return;
  queueSave(r); rerenderCard(r.id);
  if (!teacherView) { renderTiles(); updateBar(); } else renderTeacherKpi();
}
document.addEventListener('input', ev => { if (ev.target.closest('.stu')) onCardInput(ev); });
document.addEventListener('click', ev => { if (ev.target.closest('.stu')) onCardClick(ev); });
$('stuTiles').addEventListener('click', ev => { const c = ev.target.closest('.tile'); if (c) addStudent(c.dataset.name, c.dataset.grade); });
$('rosterFilter').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; rosterFilter = b.dataset.v; [...$('rosterFilter').children].forEach(x => x.classList.toggle('on', x === b)); renderTiles(); });

async function trabaiFillAll() {
  await loadTraBai(true);
  const list = dayRecs().filter(r => r.state !== 'final' && !isAbsent(r));
  let n = 0; list.forEach(r => { if (applyTraBai(r)) { n++; queueSave(r); } });
  renderDay();
  toast(n ? `Đã lấy điểm Trả Bài cho ${n}/${list.length} em.` : 'Chưa thấy bài nộp trên Web Trả Bài cho các em hôm nay.', 3500);
}

async function sendDay() {
  const date = $('taDate').value, list = dayRecs(), drafts = list.filter(r => r.state === 'draft');
  if (!drafts.length) return;
  if (!$('taName').value.trim()) { toggleShift(true); $('taName').focus(); return toast('Nhập tên trợ giảng trước khi gửi nhé.'); }
  const noEval = drafts.filter(needsScore);
  if (!await ask(`Gửi ${drafts.length} em cho giáo viên?`, (noEval.length ? `⚠️ Còn ${noEval.length} em chưa chấm điểm: ${noEval.map(r => r.student).join(', ')}.\n\n` : '') + `Ngày ${vnDate(date)}. Vẫn sửa được cho tới khi giáo viên xác nhận.`, '📨 Gửi')) return;
  await flush();
  if (Object.keys(pending).some(id => pending[id].date === date)) return toast('Còn bản chưa lưu lên máy chủ. Kiểm tra mạng rồi bấm Gửi lại.');
  $('btnSend').disabled = true;
  try {
    const d = await api('/api/day/send', { method: 'POST', body: { date } });
    toast(`📨 Đã gửi ${d.count} em cho giáo viên.`); loadDay(date, 'ta');
  } catch (e) { toast('Chưa gửi được: ' + e.message); updateBar(); }
}

// ---------------- nhập bằng giọng nói (trình duyệt hoặc app Android) ----------------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const nativeSpeech = !!(APP && APP.startSpeech);
let rec = null, recBtn = null, voiceLang = LS.get('dd_voice', 'en-US');
function stopMic() {
  if (rec) { try { rec === 'native' ? APP.stopSpeech() : rec.stop(); } catch (e) {} }
  rec = null; if (recBtn) { recBtn.classList.remove('rec'); recBtn.textContent = '🎤 Nói'; } recBtn = null;
}
function toggleMic(btn, ta) {
  if (!ta) return;
  if (rec) { const same = recBtn === btn; stopMic(); if (same) return; }
  let base = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : '';
  const put = t => { ta.value = base + t.trim(); ta.dispatchEvent(new Event('input', { bubbles: true })); };
  if (nativeSpeech) {
    window.__appSpeech = (type, text) => {
      if (rec !== 'native') return;
      if (type === 'partial') put(text);
      else if (type === 'final') { put(text); base = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : ''; }
      else if (type === 'error') { toast(text || 'Không nghe rõ, thử lại nhé.'); stopMic(); }
      else if (type === 'end') stopMic();
    };
    rec = 'native'; recBtn = btn; btn.classList.add('rec'); btn.textContent = '⏹ ' + (voiceLang === 'en-US' ? 'EN' : 'VI');
    APP.startSpeech(voiceLang); return;
  }
  if (!SR) return toast('Thiết bị chưa hỗ trợ nói – dùng nút micro trên bàn phím điện thoại nhé.');
  const r = new SR(); r.lang = voiceLang; r.continuous = true; r.interimResults = true;
  r.onresult = e => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; put(t); };
  r.onerror = e => { if (e.error === 'not-allowed') toast('Micro đang bị chặn – hãy cho phép micro.'); };
  r.onend = () => { if (rec === r) stopMic(); };
  rec = r; recBtn = btn; btn.classList.add('rec'); btn.textContent = '⏹ ' + (voiceLang === 'en-US' ? 'EN' : 'VI');
  try { r.start(); } catch (e) { stopMic(); }
}
function voiceLabel() { $('voiceBtn').textContent = voiceLang === 'en-US' ? '🇬🇧 Tiếng Anh (bấm để đổi)' : '🇻🇳 Tiếng Việt (bấm để đổi)'; }
function toggleVoiceLang() { stopMic(); voiceLang = voiceLang === 'en-US' ? 'vi-VN' : 'en-US'; LS.set('dd_voice', voiceLang); voiceLabel(); }

// ---------------- chuyển tab ----------------
function showTab(t) {
  if (t==='ta' && curTab==='teacher') { monthRequest++; Family.clear(); month={m:'',records:[],evals:{},loaded:false}; }
  curTab = t; stopMic();
  $('ta').classList.toggle('hidden', t !== 'ta'); $('teacher').classList.toggle('hidden', t !== 'teacher');
  $('tabTA').classList.toggle('on', t === 'ta'); $('tabT').classList.toggle('on', t === 'teacher');
  $('bar').classList.toggle('hidden', t !== 'ta');
  document.body.style.paddingBottom = t === 'ta' ? '' : '24px';
  if (t === 'ta') loadDay($('taDate').value, 'ta');
  else if (teacherPass) { $('tLogin').classList.add('hidden'); $('tArea').classList.remove('hidden'); tSub(tSub.cur || 'day'); }
  else setTimeout(() => $('tPass').focus(), 50);
  scrollTo(0, 0);
}
function syncAll(quiet) {
  if (!quiet) taPinSkipped = false;
  loadStudents(!quiet); loadTraBai(!quiet); flush();
  if (curTab === 'ta') loadDay($('taDate').value, 'ta'); else if (teacherPass) tSub(tSub.cur || 'day');
}

// ---------------- GIÁO VIÊN ----------------
async function teacherLogin() {
  const p = $('tPass').value.trim(); if (!p) return;
  try {
    await api('/api/teacher/login', { method: 'POST', body: { pass: p } });
    teacherPass = p; sessionStorage.setItem('dd_tpass', p); $('tPass').value = ''; $('tLoginErr').textContent = '';
    $('tabT').textContent = '🔓 Giáo viên'; showTab('teacher');
    loadStudents(false); loadTraBai(false);   // trước khi đăng nhập có thể chưa được phép tải
  } catch (e) { $('tLoginErr').textContent = e.message; }
}
function teacherLogout() {
  $('duplicates').replaceChildren();
  monthRequest++; month={m:'',records:[],evals:{},loaded:false};
  Object.values(evTimers).forEach(clearTimeout);
  Family.clear(); $('jBody').innerHTML=''; $('tDayList').innerHTML=''; attention=[]; $('attnList').innerHTML=''; $('attnCard').hidden=true;
  teacherPass = ''; sessionStorage.removeItem('dd_tpass'); $('tabT').textContent = '🔒 Giáo viên'; $('tLogin').classList.remove('hidden'); $('tArea').classList.add('hidden'); }
const SUBS = { day: 'tDay', journal: 'tJournal', month: 'tMonth', students: 'tStudents', settings: 'tSettings' };
function tSub(s) {
  if (tSub.cur==='month' && s!=='month') { monthRequest++; Family.cancel(); $('sumList').innerHTML=''; $('printArea').innerHTML=''; }
  tSub.cur = s;
  Object.entries(SUBS).forEach(([k, id]) => $(id).classList.toggle('hidden', k !== s));
  [...$('tSubs').children].forEach(b => b.classList.toggle('on', b.dataset.s === s));
  if (s === 'day') { loadDay($('tDate').value, 'teacher'); loadAttention(); }
  else if (s === 'journal') loadJournal();
  else if (s === 'month') loadMonth();
  else if (s === 'students') { renderStudentAdmin(); loadStudents(false); }
  else if (s === 'settings') renderSettings();
}
$('tSubs').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) tSub(b.dataset.s); });
// ----- học sinh cần chú ý -----
let attention = [];
const attnMessage = x => {
  const r = x.reasons[0], ngay = (r.dates || []).map(shortDate).join('; ');
  const y = { 'vang': `đã nghỉ ${r.n} buổi gần đây (${ngay})`, 'khong-lam-bai': `chưa làm bài tập ${r.n} buổi gần đây (${ngay})`, 'diem-giam': `gần đây làm bài tập chưa tốt bằng trước (điểm trung bình từ ${r.from} còn ${r.to})`,
    'thai-do': 'gần đây chưa tập trung trong giờ học', 'di-tre': `đi học trễ ${r.n} buổi gần đây`, 'lau-khong-gap': `chưa đến lớp từ ngày ${vnDate(r.since)}` }[r.kind];
  return `Chào anh/chị, em ${x.student} (${x.grade}) ${y}. Anh/chị cho ${settings.teacherName} biết tình hình của em để cùng hỗ trợ em nhé. Cảm ơn anh/chị.\n${settings.school}`;
};
async function loadAttention() {
  try { attention = (await api('/api/teacher/attention')).list || []; } catch (e) { attention = []; }
  $('attnCard').hidden = !attention.length || !teacherPass;
  $('attnTitle').textContent = `🔔 ${attention.length} em cần chú ý`;
  $('attnList').innerHTML = attention.map((x, i) => `<div class="stu-row" style="grid-template-columns:1fr auto"><div class="nm"><b>${esc(x.student)}</b> <span class="muted">${esc(x.grade)}</span>
      ${x.reasons.map(r => `<div>• ${esc(r.text)}</div>`).join('')}</div><button class="btn-sm" data-attn="${i}" aria-label="Chép tin nhắn cho phụ huynh em ${esc(x.student)}">📋 Chép tin</button></div>`).join('');
}
$('attnList').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-attn]'); if (!b) return;
  try { await copyText(attnMessage(attention[+b.dataset.attn])); toast('Đã chép tin nhắn. Dán vào Zalo rồi đọc lại trước khi gửi.', 3500); } catch (e) { toast('Không chép được: ' + e.message); }
});
function tShiftDay(n) { $('tDate').value = addDays($('tDate').value || todayISO(), n); loadDay($('tDate').value, 'teacher'); }
function renderTeacherKpi() {
  const list = Object.values(recs), c = s => list.filter(r => r.state === s).length;
  $('tDayKpi').innerHTML = `<span class="kpi">Tổng <b>${list.length}</b></span><span class="kpi ok">Có mặt <b>${list.filter(r => !isAbsent(r)).length}</b></span><span class="kpi bad">Vắng <b>${list.filter(isAbsent).length}</b></span>`
    + `<span class="kpi">Nháp <b>${c('draft')}</b></span><span class="kpi warn">Chờ xác nhận <b>${c('sent')}</b></span><span class="kpi ok">Đã xác nhận <b>${c('final')}</b></span>`;
  const byTa = {};
  list.forEach(r => { const k = r.ta || '(chưa ghi tên)'; (byTa[k] = byTa[k] || { n: 0, slots: new Set() }).n++; if (r.slot) byTa[k].slots.add(r.slot); });
  $('taSummary').innerHTML = Object.entries(byTa).map(([k, v]) => `<span class="pill" style="font-size:12.5px;padding:5px 10px">👩‍🏫 ${esc(k)}: <b>${v.n} em</b>${v.slots.size ? ' · ' + esc([...v.slots].join(', ')) : ''}</span>`).join('');
  const sent = c('sent');
  $('btnConfirmDay').textContent = sent ? `✅ Xác nhận ${sent} buổi đã gửi` : '✅ Không có buổi chờ xác nhận';
  $('btnConfirmDay').disabled = !sent;
}
async function reviewDuplicates(){
  const box=$('duplicates'),month=$('tDate').value.slice(0,7);
  box.textContent='Đang đối chiếu…';
  try{
    const data=await api('/api/teacher/duplicates?month='+month);
    if(!teacherPass||month!==$('tDate').value.slice(0,7))return;
    box.textContent=month+' · '+data.pairs.length+' cặp cần kiểm tra. Hãy xác nhận đúng người trước khi lưu trữ.';
    const describe=r=>[r.date,r.student,r.grade,r.slot,r.ta,r.id,STATUS[r.status],r.state,r.note,r.teacher_note].filter(Boolean).join(' · ');
    for(const pair of data.pairs){
      const group=document.createElement('fieldset');
      for(const [i,r] of pair.entries()){
        const p=document.createElement('p'),btn=document.createElement('button');
        p.textContent=describe(r);
        const details=document.createElement('details'),title=document.createElement('summary'),pre=document.createElement('pre');
        title.textContent='Xem đủ dữ liệu';pre.style.whiteSpace='pre-wrap';pre.textContent=JSON.stringify(r,null,2);
        details.append(title,pre);
        btn.textContent='Giữ phiếu này và lưu trữ phiếu còn lại';
        btn.onclick=async()=>{
          const other=pair[1-i];
          if(!teacherPass||Object.keys(pending).length)return toast('Hãy lưu các thay đổi và đăng nhập giáo viên.');
          const reason=prompt('Lý do đưa phiếu '+other.id+' ra khỏi báo cáo tháng');
          if(!reason?.trim()||!await ask('Xác nhận lưu trữ','Giữ '+describe(r)+'\nLưu trữ '+describe(other),'Lưu trữ',true))return;
          btn.disabled=true;
          try{
            await api('/api/teacher/duplicates',{method:'POST',body:{keep:r,remove:other,reason}});
            await loadDay($('tDate').value,'teacher');await reviewDuplicates();
          }catch(e){toast(e.message);btn.disabled=false}
        };
        group.append(p,details,btn);
      }
      box.append(group);
    }
    for(const x of data.history){
      const section=document.createElement('details'),title=document.createElement('summary'),pre=document.createElement('pre');
      title.textContent='Đã lưu trữ · '+new Date(x.archived_at).toLocaleString('vi-VN')+' · giữ '+x.kept+' · '+x.reason;
      pre.style.whiteSpace='pre-wrap';pre.textContent=JSON.stringify(JSON.parse(x.original),null,2);
      section.append(title,pre);box.append(section);
    }
  }catch(e){box.textContent=e.message}
}
function renderTeacherDay() {
  const list = Object.values(recs).sort(byGrade);
  renderTeacherKpi();
  $('tDayList').innerHTML = list.length ? list.map(r => cardHTML(r, true)).join('') : '<div class="card empty"><span class="ic">📭</span>Ngày này chưa có điểm danh.</div>';
}
async function confirmIds(ids, label) {
  if (!ids.length || !await ask(`Xác nhận ${ids.length} buổi${label || ''}?`, 'Sau khi xác nhận, trợ giảng không sửa được nữa.', '✅ Xác nhận')) return false;
  await flush();
  try { const d = await api('/api/teacher/confirm', { method: 'POST', body: { ids } }); toast(`Đã xác nhận ${d.count} buổi.`); return true; }
  catch (e) { toast(e.message); return false; }
}
async function confirmDay() { if (await confirmIds(Object.values(recs).filter(r => r.state === 'sent').map(r => r.id))) loadDay($('tDate').value, 'teacher'); }

// Liên kết chỉ đọc với Web Trả Bài. Không dùng bảng điểm rút gọn của trợ giảng.
const courseKey = g => norm(g).replace(/^(?:lớp|lop|class|grade)\s*(?=\d)/,'').replace(/(\d)\s+(?=[a-z])/g,'$1');
const studentKey = (n,g) => JSON.stringify([norm(n),courseKey(g)]);
const countWords = rows => {
  const totals = { correct:0, total:0, count:rows.length, days:new Set(rows.map(r => r.date)).size };
  const errors = new Map(), lessons = new Map();
  for (const r of rows) {
    totals.total += r.total; totals.correct += r.score;
    const k = norm(r.lesson);
    if (!lessons.has(k)) lessons.set(k,{ name:r.lesson, n:0, score:0, total:0 });
    const l = lessons.get(k);
    l.n++; l.score += r.score; l.total += r.total;
    for (const word of new Set(r.words.split(/[,;\n]/).map(norm).filter(Boolean))) {
      errors.set(word,(errors.get(word)||0)+1);
    }
  }
  totals.rate = totals.total ? sc(totals.correct*100/totals.total)+'%' : '–';
  totals.review = [...errors].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],'vi')).slice(0,10).map(x=>x[0]);
  totals.lessons = [...lessons.values()];
  return totals;
};
const Family = (() => {
  const endpoint = 'https://script.google.com/macros/s/AKfycbwz5Dy_QesIAxt1SddihNqaj28Xzbn2GmeA2makQQ7HviHn2nlQgbtdifBtoP1_6hkEGQ/exec';
  let pin = '', seq = 0, controller, legacy = false;
  let state = {phase:'idle'};
  const isOn = () => !!teacherPass && tSub.cur === 'month' && curTab === 'teacher';
  const iso = value => {
    const s = String(value || '').trim();
    let a = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[ T])/);
    let b = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|[ ,])/);
    const v = a ? a[1]+'-'+pad(a[2])+'-'+pad(a[3]) : b ? b[3]+'-'+pad(b[2])+'-'+pad(b[1]) : '';
    return v && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v ? v : '';
  };
  function clean(data,m) {
    if (!data || !Array.isArray(data.attempts) || !Array.isArray(data.roster)) throw Error('FORMAT');
    const roster = new Map(), conflicts = new Set(), identities = new Map();
    const names = new Map(), seen = new Set(), results = new Map();
    let skipped = 0, count = 0;
    function mark(name,grade) {
      if (!names.has(norm(name))) names.set(norm(name),new Set());
      names.get(norm(name)).add(courseKey(grade));
    }
    data.roster.forEach((a,i) => {
      if (!a || !norm(a.name)) return;
      const id = a.id ? String(a.id) : 'old:'+i;
      const courses = a.grades && a.grades.length ? a.grades : [a.grade];
      for (const grade of courses) {
        if (!norm(grade)) continue;
        mark(a.name,grade);
        const key = studentKey(a.name,grade);
        if (roster.has(key) && roster.get(key)!==id) conflicts.add(key);
        roster.set(key,id);
        if (!identities.has(id)) identities.set(id,new Set());
        identities.get(id).add(key);
      }
    });
    for (const r of data.attempts) {
      if (!r || /sao\s*lớp\s*3d|(?:làm|luyện)\s*đề|đề thi|exam/i.test(r.part || '')) continue;
      const date = iso(r.date) || iso(r.at);
      if (date && date.slice(0,7)!==m) continue;
      const name = String(r.name||'').trim(), grade = String(r.grade||'').trim();
      const score=Number(r.score), total=Number(r.total);
      if (!date || !name || !grade || r.score==null || !String(r.score).trim() ||
          !Number.isInteger(score) || !Number.isInteger(total) || total<1 || score<0 || score>total) {
        skipped++; continue;
      }
      // getResults.id là mã lượt nộp. teacherStudyData.id là mã học sinh, không phải mã lượt.
      if (data.legacy && r.id) {
        if (seen.has(String(r.id))) continue;
        seen.add(String(r.id));
      }
      const key = studentKey(name,grade);
      mark(name,grade);
      if (!courseKey(grade)) { skipped++; continue; }
      if (!data.legacy && r.id) {
        const id = String(r.id);
        if ((roster.has(key) && roster.get(key)!==id) ||
            (identities.has(id) && !identities.get(id).has(key))) conflicts.add(key);
        roster.set(key,id);
      }
      if (!results.has(key)) results.set(key,{name,grade,items:[]});
      results.get(key).items.push({date,score,total,lesson:String(r.lesson||'Bài chưa đặt tên').trim(),
        part:String(r.part||''),words:String(r.words || r.wrongWords || '').slice(0,1500)});
    }
    for (const [key,entry] of results) {
      if (conflicts.has(key)) { skipped += entry.items.length; results.delete(key); continue; }
      entry.items.sort((a,b)=>a.date.localeCompare(b.date));
      entry.stats = countWords(entry.items); count += entry.items.length;
    }
    return {phase:'ready',m,results,conflicts,names,count,skipped,legacy:!!data.legacy};
  }
  async function rpc(fn,args,signal) {
    const res = await fetch(endpoint,{ method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
      body:JSON.stringify({action:'rpc',fn,args}), credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'follow',signal });
    if (!res.ok) throw Error('NETWORK');
    const j = await res.json();
    if (!j || j.rpc!==true) throw Error('FORMAT');
    if (!j.ok) {
      if (fn==='teacherStudyData' && /Hàm không được phép.*teacherStudyData/i.test(j.error||'')) throw Error('LEGACY');
      if (/sai.*pin|invalid pin/i.test(j.error||'')) throw Error('PIN');
      throw Error('RPC');
    }
    return j.value;
  }
  async function read(m,secret,signal) {
    const from=m+'-01', to=m+'-'+new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate();
    if (!legacy) {
      try { return clean(await rpc('teacherStudyData',[secret,from,to],signal),m); }
      catch (e) { if (e.message!=='LEGACY') throw e; }
    }
    // Máy chủ cũ không có dữ liệu theo tháng. Lọc ngay trên thiết bị, không gọi getAccounts.
    const attempts = await rpc('getResults',[secret],signal);
    const raw = await rpc('getData',[],signal);
    const info = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!info || (info.accountsOn && !Array.isArray(info.roster))) throw Error('FORMAT');
    return clean({attempts,roster:info.roster||[],legacy:true},m);
  }
  function status() {
    const phase = state.phase, ready = phase==='ready', busy = phase==='loading';
    const el = $('tbStatus');
    el.className = phase;
    el.textContent = ready ? `Tháng ${monthLabel()} · ${state.count} lượt nộp của ${state.results.size} học sinh${state.skipped?' · Đã bỏ qua '+state.skipped+' lượt thiếu dữ liệu hoặc trùng tên.':''}` :
      busy ? 'Đang lấy kết quả từ Trả Bài…' :
      phase==='error' ? state.error : 'Nhập PIN giáo viên Trả Bài để ghép kết quả theo tháng. PIN chỉ dùng trong phiên này.';
    $('tbPin').classList.toggle('hidden',!!pin || busy);
    $('tbConnect').disabled = busy || !month.loaded;
    $('tbConnect').textContent = ready ? 'Cập nhật' : busy ? 'Đang tải…' : 'Kết nối';
    $('tbOff').classList.toggle('hidden', !pin && !busy && phase!=='error');
    $('tbLink').classList.toggle('linked',ready);
  }
  function cancel() {
    seq++;
    if (controller) controller.abort();
    controller=null;
    state = {phase:'idle'};
  }
  function clear() {
    cancel(); pin=''; legacy=false; $('tbPin').value='';
    $('printArea').innerHTML=''; $('sumList').innerHTML='';
    status();
  }
  async function connect() {
    if (!isOn() || !month.loaded || !month.m) return;
    const secret = pin || $('tbPin').value.trim();
    if (!secret) { $('tbPin').focus(); return toast('Nhập PIN của giáo viên bên Trả Bài.'); }
    if (rec) stopMic();
    const target = month;
    $('tbPin').value=''; cancel(); $('printArea').innerHTML='';
    const ticket = seq, ctl = controller = new AbortController();
    state={phase:'loading'}; status(); renderMonth();
    const timer=setTimeout(()=>ctl.abort(),60000);
    try {
      const data = await read(target.m,secret,ctl.signal);
      if (seq!==ticket || month!==target || !isOn()) return;
      state=data; pin=secret; legacy=data.legacy;
    } catch (e) {
      if (seq!==ticket || month!==target || !isOn()) return;
      pin='';
      state={phase:'error',error:e.message==='PIN' ? 'PIN Trả Bài chưa đúng. Vui lòng nhập lại.' :
        'Chưa lấy được kết quả Trả Bài. Kiểm tra mạng và kết nối lại. Báo cáo hiện chỉ có điểm danh.'};
    } finally {
      clearTimeout(timer);
      if (seq===ticket && month===target && isOn()) { controller=null; status(); renderMonth(); }
    }
  }
  $('tbConnect').onclick=connect;
  $('tbPin').onkeydown=e=>{ if(e.key==='Enter'){e.preventDefault();connect();} };
  $('tbOff').onclick=()=>{ clear(); renderMonth(); };
  return { cancel, clear, status, connect, ready:()=>state.phase==='ready' && state.m===month.m,
    data:()=>state, linked:()=>!!pin, busy:()=>state.phase==='loading' };
})();


let monthRequest=0;
let month={m:'',records:[],evals:{},loaded:false};
async function fetchMonth(m) {
  const request=++monthRequest;
  Family.cancel();
  month={m,records:[],evals:{},loaded:false};
  $('jBody').innerHTML=$('sumList').innerHTML=$('printArea').innerHTML='';
  $('progTxt').textContent=''; $('progBar').style.width='0';
  $('jConfirm').disabled=$('monthlyActions').disabled=true;
  if(!/^\d{4}-\d{2}$/.test(m)) {setSync('Chọn tháng báo cáo','warn');return false;}
  setSync('Đang tải tháng '+m.slice(5)+'/'+m.slice(0,4)+'…','warn');
  try {
    const d=await api('/api/teacher/month?month='+m);
    if(request!==monthRequest || !teacherPass) return false;
    month={m,records:d.records,evals:Object.fromEntries(d.evals.map(e=>[norm(e.student),e.text])),loaded:true};
    setSync('Đã đồng bộ');return true;
  } catch(e) {
    if(request===monthRequest) {
      setSync(e.message,'err');
      $('sumList').innerHTML='<div class="card empty">Chưa tải được điểm danh. Kiểm tra mạng và bấm Đồng bộ.</div>';
    }
    return false;
  }
}
// ----- nhật ký -----
let jLimit = 60;
async function loadJournal() { jLimit = 60; await fetchMonth($('jMonth').value); renderJournal(); }
function journalRows() {
  const q = fold($('jSearch').value), cls = $('jCls').value, st = $('jState').value;
  return month.records.filter(r => (!cls || r.grade === cls) && (!st || r.state === st) && (!q || fold([r.student, r.ta, r.lesson, r.note].join(' ')).includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || a.student.localeCompare(b.student, 'vi'));
}
function renderJournal() {
  const rows = journalRows(), sent = rows.filter(r => r.state === 'sent');
  $('jInfo').textContent = `${rows.length} buổi · ${rows.filter(r => !isAbsent(r)).length} có mặt · ${sent.length} chờ xác nhận`;
  $('jConfirm').textContent = sent.length ? `✅ Xác nhận ${sent.length} buổi đang lọc` : '✅ Không có buổi chờ';
  $('jConfirm').disabled = !sent.length;
  $('jBody').innerHTML = rows.slice(0, jLimit).map(r => `<tr class="click" data-date="${r.date}" data-id="${esc(r.id)}">
      <td><b>${shortDate(r.date)}</b><div class="muted">${esc(r.slot)}</div></td>
      <td><b>${esc(r.student)}</b><div class="muted">${esc(r.grade)}${r.ta ? ' · TG ' + esc(r.ta) : ''}</div></td>
      <td class="num">${isAbsent(r) ? `<span class="pill p-${r.status}">${STATUS[r.status]}</span>` : `🙂 ${r.att ?? '–'} · 📚 ${r.hw ?? '–'}${r.status === 'late' ? '<div class="pill p-late">Trễ</div>' : ''}`}</td>
      <td>${r.lesson ? '<b>' + esc(r.lesson) + '</b> ' : ''}${esc(r.note)}${r.teacher_note ? '<div class="muted">👩‍🏫 ' + esc(r.teacher_note) + '</div>' : ''}</td>
      <td><span class="pill ${STATE[r.state][1]}">${STATE[r.state][0]}</span></td></tr>`).join('')
    || '<tr><td colspan="5" class="empty">Không có buổi nào.</td></tr>';
  $('jMore').classList.toggle('hidden', rows.length <= jLimit);
}
function journalMore() { jLimit += 100; renderJournal(); }
async function journalConfirm() { if (await confirmIds(journalRows().filter(r => r.state === 'sent').map(r => r.id), ' đang lọc')) loadJournal(); }
$('jBody').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-date]'); if (!tr) return; $('tDate').value = tr.dataset.date; openIds.clear(); openIds.add(tr.dataset.id); loadedDate = tr.dataset.date + 'teacher'; tSub('day'); scrollToCard(tr.dataset.id); });

// ----- báo cáo phụ huynh theo tháng -----
const monthLabel = () => { const m = month.m || $('tMonthSel').value; return m.slice(5) + '/' + m.slice(0, 4); };
async function loadMonth() {
  const m = $('tMonthSel').value;
  const promise = fetchMonth(m);
  Family.status();
  if (!await promise || curTab!=='teacher' || tSub.cur!=='month') return;
  if (Family.linked()) return Family.connect();
  Family.status(); renderMonth();
}
const avgOf = (rows, f) => { const v = rows.filter(r => !isAbsent(r) && r[f] != null); return v.length ? v.reduce((s, r) => s + r[f], 0) / v.length : null; };
function combinedGroups() {
  const data = Family.data(), ready = Family.ready();
  if (month.source === data && month.groups) return month.groups;
  const by = new Map(), names = new Map();
  function add(name,grade) {
    const key = studentKey(name,grade);
    if (!by.has(key)) {
      const k = '@dd2'+key;
      by.set(key,{ k, name, grade, rows:[], linked:ready, blocked:ready && data.conflicts.has(key), tb:null });
      names.set(norm(name),(names.get(norm(name))||0)+1);
    }
    return by.get(key);
  }
  month.records.filter(r => r.state==='sent'||r.state==='final').forEach(r => add(r.student,r.grade).rows.push(r));
  if (ready) for (const x of data.results.values()) add(x.name,x.grade).tb=x;
  month.groups = [...by.values()].map(g => {
    g.rows.sort((a,b)=>a.date.localeCompare(b.date));
    const half = Math.ceil(g.rows.length / 2), a1 = avgOf(g.rows.slice(0,half),'hw'), a2 = avgOf(g.rows.slice(half),'hw');
    // Chỉ hiển thị nhận xét cũ (khóa tên) nếu không thể trùng với lớp khác.
    const n=norm(g.name);
    g.legacyEval = g.rows.length && !g.blocked && names.get(n)===1 && (!ready || !data.names.has(n) ||
      (data.names.get(n).size===1 && data.names.get(n).has(courseKey(g.grade)))) &&
      typeof month.evals[n]==='string' ? month.evals[n] : '';
    return Object.assign(g,{
      present:g.rows.filter(r=>!isAbsent(r)).length, late:g.rows.filter(r=>r.status==='late').length,
      absent:g.rows.filter(isAbsent).length, excused:g.rows.filter(r=>r.status==='excused').length,
      attN:avgOf(g.rows,'att'), hwN:avgOf(g.rows,'hw'),
      trend:g.rows.length>=4 && a1!=null && a2!=null ? a2-a1 : 0,
      waiting:g.rows.filter(r=>r.state==='sent').length
    });
  }).sort(byGrade);
  month.source=data;
  return month.groups;
}
const evaluation = g => month.evals[g.k] == null ? g.legacyEval : month.evals[g.k];
function groupMonth() {
  const grade=$('tCls').value;
  return combinedGroups().filter(g=>grade==='ALL'||courseKey(g.grade)===courseKey(grade));
}
function filteredGroups() {
  const f=$('tFilter').value, q=fold($('tStuSearch').value);
  return groupMonth().filter(g=>(!q||fold(g.name).includes(q)) && (f==='all' ||
    (f==='both' && g.tb && g.rows.length) || (f==='only' && g.tb && !g.rows.length) ||
    (f==='missing' && g.linked && !g.tb) || (f==='done' && evaluation(g).trim()) ||
    (f==='todo' && !evaluation(g).trim())));
}
function classOptions() {
  const sel=$('tCls'), current=sel.value;
  const grades=new Map();
  for (const g of combinedGroups()) grades.set(courseKey(g.grade),g.grade);
  const entries=[...grades.values()].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
  sel.innerHTML='<option value="ALL">Tất cả các lớp</option>'+entries.map(x=>'<option>'+esc(x)+'</option>').join('');
  sel.value=grades.get(courseKey(current)) || 'ALL';
}
function noteFor(g) {
  return g.blocked ? 'Trùng tên hoặc mã học sinh chưa khớp. Cần kiểm tra danh sách trước khi gửi.' :
    !g.linked ? 'Chưa kết nối Trả Bài.' : !g.tb ? 'Không tìm thấy lượt nộp khớp họ tên và lớp trong tháng.' : '';
}
function vocabText(g) {
  if (!g.tb) return noteFor(g);
  const s=g.tb.stats;
  return `${s.count} lượt nộp trong ${s.days} ngày · ${s.correct}/${s.total} từ đúng ngay lần đầu (${s.rate})`;
}
function vocabPanel(g) {
  if (!g.tb) return '<div class="tb-empty">'+esc(noteFor(g))+'</div>';
  const s = g.tb.stats;
  return `<section class="vocab">
    <div class="vocab-top"><b>Trả bài từ vựng</b><strong>${s.rate}</strong></div>
    <div class="vocab-meter"><span style="width:${100*s.correct/s.total}%"></span></div>
    <div class="vocab-line">${s.correct}/${s.total} từ đúng ngay lần đầu · ${s.count} lượt nộp · ${s.days} ngày</div>
    ${s.review.length ? '<p><b>Cần ôn</b> · '+esc(s.review.join(', '))+'</p>':''}
    <details><summary>Xem ${s.lessons.length} bài và từng lượt nộp</summary>
    ${g.tb.items.map(r=>'<div class="vocab-row"><span>'+esc(shortDate(r.date))+'</span><span>'+esc(r.lesson)+(r.part?' · '+esc(r.part):'')+'</span><b>'+r.score+'/'+r.total+'</b></div>').join('')}
    </details></section>`;
}
function vocabPrint(g) {
  if (!g.tb) return '<p>'+esc(noteFor(g))+'</p>';
  const s=g.tb.stats;
  return '<p class="rp-vocab"><b>'+esc(vocabText(g))+'</b>'+
    (s.review.length?'<br>Từ cần ôn · '+esc(s.review.join(', ')):'')+'</p>'+
    '<table class="rp-tb vocab-table"><thead><tr><th>Bài từ vựng</th><th>Lượt nộp</th><th>Đúng lần đầu</th><th>Tỷ lệ</th></tr></thead><tbody>'+
    s.lessons.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+x.n+'</td><td>'+x.score+'/'+x.total+'</td><td>'+sc(x.score*100/x.total)+'%</td></tr>').join('')+'</tbody></table>';
}
function autoComment(g) {
  const sentences=[];
  if (g.rows.length) {
    let intro=`Trong tháng ${monthLabel()}, con đi học ${g.present}/${g.rows.length} buổi`;
    if (g.late) intro+=`, đi trễ ${g.late} buổi`;
    if (g.absent) intro+=`, vắng ${g.absent} buổi`;
    sentences.push(intro+'.');
  }
  if (g.attN!=null) sentences.push(`Thái độ học tập của con đạt ${sc(g.attN)}/10.`);
  if (g.hwN!=null) sentences.push(`Điểm bài tập trung bình trên phiếu là ${sc(g.hwN)}/10.`);
  if (g.tb) {
    const t=g.tb.stats;
    sentences.push(`Con đã trả bài từ vựng ${t.count} lượt trong ${t.days} ngày, đúng ngay lần đầu ${t.correct}/${t.total} từ (${t.rate}).`);
    if (t.review.length) sentences.push('Mong gia đình cùng con ôn thêm các từ '+t.review.slice(0,5).join(', ')+'.');
  }
  const lessons=uniq(g.rows.filter(r=>!isAbsent(r)).map(r=>r.lesson));
  if (lessons.length) sentences.push('Trên lớp, con đã học '+lessons.join(', ')+'.');
  const notes=uniq(g.rows.filter(r=>!isAbsent(r)).map(r=>r.note)).slice(-3);
  return sentences.concat(notes.map(dot)).join(' ').slice(0,4000);
}
function renderMonth() {
  if (!teacherPass || tSub.cur!=='month' || !month.loaded) return;
  if (Family.busy()) {
    $('sumList').innerHTML='<div class="card empty">Đang ghép điểm danh với kết quả Trả Bài…</div>';
    $('monthlyActions').disabled=true; return;
  }
  classOptions();
  const gs=groupMonth(), list=filteredGroups(), done=gs.filter(g=>evaluation(g).trim()).length;
  $('progBar').style.width=gs.length?done*100/gs.length+'%':'0';
  $('progTxt').textContent=gs.length?done+'/'+gs.length+' em đã có nhận xét':'';
  $('monthlyActions').disabled=!list.length;
  $('sumList').innerHTML=list.length?list.map(sumCard).join(''):
    '<div class="card empty">'+(gs.length?'Không có học sinh khớp bộ lọc.':'Chưa có dữ liệu trong tháng đã chọn.')+'</div>';
  $('btnCopyAll').textContent='Sao chép nhóm đã lọc';
}
function exportSummary() {
  const list=filteredGroups(); if(!list.length || Family.busy()) return;
  const rows=[['Tháng','Học sinh','Lớp','Buổi có mặt','Tổng buổi','Trễ','Vắng','Thái độ /10','Bài tập /10','Lượt nộp','Ngày trả bài','Từ đúng lần đầu','Tổng từ','Tỷ lệ đúng','Từ ôn','Trạng thái','Nhận xét']];
  for(const g of list) {
    const t=g.tb && g.tb.stats, a=g.rows.length;
    if (g.blocked) {rows.push([month.m,g.name,g.grade,...Array(12).fill(''),noteFor(g),'']);continue;}
    rows.push([month.m,g.name,g.grade,a?g.present:'',a||'',a?g.late:'',a?g.absent:'',g.attN,g.hwN,
      t&&t.count,t&&t.days,t&&t.correct,t&&t.total,t&&t.rate,t&&t.review.join(', '),noteFor(g)||(!a?'Chỉ có Trả Bài':'Đã ghép'),evaluation(g)]);
  }
  const quote=v=>{
    let s=v==null?'':String(v);
    if (/^\s*[=+@-]/.test(s)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  const csv='\ufeff'+rows.map(r=>r.map(quote).join(',')).join('\r\n'), name='BaoCao_'+month.m+'.csv';
  if (APP && APP.saveFile) return APP.saveFile(name,'text/csv',csv);
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

function sumCard(g) {
  const ev=evaluation(g), safe=esc(g.name)+' <span class="muted">'+esc(g.grade)+'</span>';
  if (g.blocked) return `<div class="sum hold"><b>${safe}</b><p>${esc(noteFor(g))}</p></div>`;
  return `<div class="sum ${ev.trim()?'done':''}" data-k="${esc(g.k)}">
    <div class="sum-head"><div class="student-label"><div class="av" style="background:${colorOf(g.name)}">${esc(initials(g.name))}</div><b>${safe}</b></div>
      <span class="pill ${ev.trim()?'p-present':'p-todo'}" data-evbadge>${ev.trim()?'Đã có nhận xét':'Chưa có nhận xét'}</span></div>
    ${g.rows.length ? `<div class="stats">
      <span class="stat">Đi học <b>${g.present}/${g.rows.length}</b> buổi</span>
      ${g.late?'<span class="stat">Trễ <b>'+g.late+'</b></span>':''}
      ${g.absent?'<span class="stat">Vắng <b>'+g.absent+'</b></span>':''}
      <span class="stat">Thái độ <b>${sc(g.attN)}</b></span><span class="stat">Bài tập <b>${sc(g.hwN)}</b></span>
      ${g.waiting?'<span class="stat" style="background:var(--warn-l)">'+g.waiting+' buổi chờ xác nhận</span>':''}
    </div>` : '<p class="muted">Chưa có phiếu điểm danh đã gửi trong tháng.</p>'}
    ${vocabPanel(g)}
    ${g.rows.length ? `<details class="tl"><summary>Xem ${g.rows.length} buổi học</summary>
      ${g.rows.map(r=>`<div class="tl-row"><b>${shortDate(r.date)}</b> · ${STATUS[r.status]}${!isAbsent(r)&&r.att!=null?' · Thái độ '+r.att:''}${!isAbsent(r)&&r.hw!=null?' · Bài tập '+r.hw:''}${r.lesson?' · '+esc(r.lesson):''}
        ${r.note?'<div>Nhận xét · '+esc(r.note)+'</div>':''}${r.trabai?'<div>Trả Bài trên phiếu · '+esc(r.trabai)+'</div>':''}${r.todo?'<div>Dặn dò · '+esc(r.todo)+'</div>':''}${r.teacher_note?'<div>Ghi chú nội bộ · '+esc(r.teacher_note)+'</div>':''}</div>`).join('')}
    </details>`:''}
    <label>Nhận xét gửi phụ huynh <span class="saved" data-saved></span></label>
    <div class="note-box"><button class="mic" data-act="mic2">🎤 Nói</button><textarea maxlength="4000" rows="4" data-ev placeholder="Tạo nhận xét từ hai nguồn hoặc viết tại đây…">${esc(ev)}</textarea></div>
    <div class="tools" style="margin-top:8px">
      <button class="btn-pri btn-sm" data-sact="auto">Tạo nhận xét</button>
      <button class="btn-sm" data-sact="preview">Xem trước</button>
      <button class="btn-sky btn-sm" data-sact="zalo">${APP?'Chia sẻ Zalo':'Copy gửi Zalo'}</button>
      <button class="btn-sm" data-sact="print">In / PDF</button>
    </div>
  </div>`;
}

const evTimers = {}, evSaves = {};
function saveEval(k, text, el) {
  if (k.length>120) return toast('Tên và lớp quá dài để lưu. Hãy rút ngắn trong danh sách.');
  month.evals[k] = text;
  const card = el && el.closest('.sum');
  if (card) {
    card.classList.toggle('done', !!text.trim());
    const b = card.querySelector('[data-evbadge]'); b.className = 'pill ' + (text.trim() ? 'p-present' : 'p-todo'); b.textContent = text.trim() ? '✅ Đã có nhận xét' : '✏️ Chưa có nhận xét';
    const sv = card.querySelector('[data-saved]'); sv.textContent = 'đang lưu…'; sv.style.color = '';
  }
  const m = month.m, timerKey = m + '|' + k;
  clearTimeout(evTimers[timerKey]);
  evTimers[timerKey] = setTimeout(async () => {
    const sv = card && card.querySelector('[data-saved]');
    if (!teacherPass) return;
    const previous = evSaves[timerKey] || Promise.resolve();
    const save = previous.catch(() => {}).then(() => api('/api/teacher/eval', {method:'POST',body:{month:m, student:k, text}}));
    evSaves[timerKey] = save;
    try { await save; if (sv && el.value === text) sv.textContent = '✓ đã lưu'; }
    catch (e) { if (sv) { sv.textContent = '⚠️ chưa lưu'; sv.style.color = 'var(--bad)'; } toast('Chưa lưu được nhận xét: ' + e.message); }
    if (evSaves[timerKey] === save) delete evSaves[timerKey];
    if (month.m !== m) return;
    const gs = groupMonth(), done = gs.filter(x => evaluation(x).trim()).length;
    $('progBar').style.width = gs.length ? (done / gs.length * 100) + '%' : '0';
    $('progTxt').textContent = `${done}/${gs.length} em đã có nhận xét`;
  }, 700);
}
$('sumList').addEventListener('input', ev => { if (ev.target.matches('textarea[data-ev]')) saveEval(ev.target.closest('.sum').dataset.k, ev.target.value, ev.target); });
$('sumList').addEventListener('click', async ev => {
  const btn = ev.target.closest('button'); if (!btn) return;
  if (!teacherPass || Family.busy()) return;
  const card = btn.closest('.sum'), k = card.dataset.k, g = groupMonth().find(x => x.k === k), ta = card.querySelector('textarea[data-ev]');
  if (!g || g.blocked) return;
  if (btn.dataset.sact==='preview') {
    if (await ask('Xem trước · '+g.name,zaloText(g),APP?'Chia sẻ':'Sao chép') && teacherPass && card.isConnected) shareText(zaloText(g),'Báo cáo '+g.name);
    return;
  }
  if (btn.dataset.act === 'mic2') return toggleMic(btn, ta);
  if (btn.dataset.sact === 'auto') {
    if (ta.value.trim() && !await ask('Thay nhận xét hiện tại?', 'Nhận xét đang có sẽ được thay bằng bản tạo tự động.', 'Thay')) return;
    if (!card.isConnected) return;
    ta.value = autoComment(g); saveEval(k, ta.value, ta); ta.focus();
  } else if (btn.dataset.sact === 'zalo') shareText(zaloText(g), 'Báo cáo ' + g.name);
  else if (btn.dataset.sact === 'print') printReports([g]);
});
function shareText(text, title) {
  if (APP && APP.share) return APP.share(text, title || 'Báo cáo học tập');
  copyText(text).then(() => toast('Đã copy – mở Zalo và dán gửi phụ huynh.'), () => toast('Không copy được, thử lại nhé.'));
}
async function draftAll() {
  const snapshot=month, gs = filteredGroups().filter(g => !g.blocked && g.k.length<=120 && !evaluation(g).trim());
  if (!gs.length) return toast('Em nào cũng đã có nhận xét rồi.');
  if (!await ask(`Tạo nhận xét cho ${gs.length} em chưa có?`, 'Em đã có nhận xét sẽ giữ nguyên. Hãy đọc lại và sửa trước khi gửi.', '✨ Tạo')) return;
  if (snapshot!==month || Family.busy() || !teacherPass) return;
  const items = gs.map(g => ({ student: g.k, text: autoComment(g) }));
  try {
    for (let i=0;i<items.length;i+=40) {
      if (snapshot!==month || !teacherPass) return;
      const chunk=items.slice(i,i+40);
      await api('/api/teacher/evals', {method:'POST',body:{month:snapshot.m,items:chunk}});
      if (snapshot!==month) return;
      chunk.forEach(x=>month.evals[x.student]=x.text);
    }
    renderMonth(); toast(`Đã tạo nhận xét cho ${gs.length} em.`);
  } catch (e) { toast('Chưa tạo được: ' + e.message); }
}
const tName = () => settings.teacherName || '';
function zaloText(g) {
  const ev=evaluation(g).trim(), tn=tName(), ln=[];
  ln.push('BÁO CÁO HỌC TẬP THÁNG '+monthLabel(),g.name+' · '+g.grade,'','ĐIỂM DANH');
  if (g.rows.length) {
    ln.push(`• Đi học ${g.present}/${g.rows.length} buổi${g.late?', trễ '+g.late+' buổi':''}${g.absent?', vắng '+g.absent+' buổi':''}.`);
    if(g.attN!=null) ln.push('• Thái độ học tập: '+sc(g.attN)+'/10');
    if(g.hwN!=null) ln.push('• Bài tập trên phiếu: '+sc(g.hwN)+'/10');
  } else ln.push('Chưa có phiếu điểm danh đã gửi trong tháng.');
  ln.push('','TRẢ BÀI TỪ VỰNG',vocabText(g));
  if (g.tb) {
    const t=g.tb.stats;
    t.lessons.forEach(x=>ln.push('• '+x.name+' — '+x.score+'/'+x.total+' từ'+(x.n>1?' ('+x.n+' lượt)':'')));
    if(t.review.length) ln.push('Từ cần ôn: '+t.review.join(', ')+'.');
  }
  if(ev)ln.push('','NHẬN XÉT CỦA GIÁO VIÊN',ev);
  if (g.rows.length) ln.push('','CHI TIẾT BUỔI HỌC');
  for(const r of g.rows) {
    let line=shortDate(r.date)+' · '+STATUS[r.status];
    if(!isAbsent(r)) line+=(r.att!=null?' · Thái độ '+r.att+'/10':'')+(r.hw!=null?' · Bài tập '+r.hw+'/10':'');
    ln.push(line);
    if(r.lesson)ln.push('   Bài học: '+cap(r.lesson));
    if(r.note && !isAbsent(r))ln.push('   Nhận xét: '+dot(r.note));
  }
  const todo=uniq(g.rows.map(r=>r.todo)).slice(-5);
  if(todo.length)ln.push('','DẶN DÒ',...todo.map(s=>'• '+dot(s)));
  ln.push('','Cảm ơn phụ huynh đã đồng hành cùng con!'+(tn?'\n'+tn:''));
  return ln.join('\n');
}
async function copyAll() {
  const gs=filteredGroups().filter(g=>!g.blocked), snapshot=month;
  if(!gs.length||Family.busy()) return toast('Chưa có báo cáo để sao chép.');
  if(gs.length>1 && !await ask('Sao chép '+gs.length+' báo cáo vào cùng một văn bản?',
    'Bản gộp chỉ dùng nội bộ. Để gửi phụ huynh, hãy chọn riêng từng em.','Sao chép nội bộ'))return;
  if(snapshot!==month || !teacherPass || Family.busy())return;
  try { await copyText(gs.map(zaloText).join('\n\n━━━━━━━━━━━━━━━━\n\n')); toast('Đã sao chép '+gs.length+' báo cáo.'); }
  catch(e){ toast('Chưa sao chép được.'); }
}
function reportHTML(g) {
  const ev=evaluation(g).trim(),todos=uniq(g.rows.map(r=>r.todo)).slice(-5),tn=tName();
  const tile=(label,big,small)=>`<div class="rp-tile"><div class="rp-tl">${label}</div><div class="rp-big">${big}</div><div class="rp-sm">${small}</div></div>`;
  return `<div class="rp">
    <div class="rp-top"><div class="rp-school">${esc(settings.school || 'MS. NGHI ENGLISH')}</div>
      <h2>BÁO CÁO HỌC TẬP</h2><div class="rp-month">Tháng ${monthLabel()}</div></div>
    <div class="rp-info"><div>Học sinh: <b>${esc(g.name)}</b></div><div><b>${esc(/^lớp\s/i.test(g.grade)?g.grade:'Lớp '+g.grade)}</b></div>${tn?'<div>Giáo viên: <b>'+esc(tn)+'</b></div>':''}</div>
    <h3>Điểm danh và đánh giá trên lớp</h3>
    ${g.rows.length ? `<div class="rp-tiles">
      ${tile('Đi học',g.present+'/'+g.rows.length+' buổi',[g.late?'Trễ '+g.late+' buổi':'',g.absent?'Vắng '+g.absent+' buổi':''].filter(Boolean).join(' · ')||'Đi học đầy đủ')}
      ${tile('Thái độ học tập',g.attN==null?'–':sc(g.attN)+'/10',wordCap(g.attN))}
      ${tile('Bài tập trên phiếu',g.hwN==null?'–':sc(g.hwN)+'/10',wordCap(g.hwN))}
    </div>` : '<p>Chưa có phiếu điểm danh đã gửi trong tháng.</p>'}
    <h3>Trả bài từ vựng</h3>${vocabPrint(g)}
    <h3>Nhận xét của giáo viên</h3>
    ${ev?'<div class="rp-box">'+esc(ev)+'</div>':'<div class="rp-lines"><div></div><div></div></div>'}
    ${g.rows.length?`<h3>Chi tiết từng buổi học</h3>
    <table class="rp-tb"><thead><tr><th>Ngày</th><th>Đi học</th><th>Thái độ</th><th>Bài tập</th><th>Bài học và nhận xét</th></tr></thead><tbody>
    ${g.rows.map(r=>`<tr><td class="nw">${shortDate(r.date)}</td><td>${STATUS[r.status]}</td>
      <td class="c">${isAbsent(r)||r.att==null?'–':r.att+'/10'}</td><td class="c">${isAbsent(r)||r.hw==null?'–':r.hw+'/10'}</td>
      <td>${r.lesson?'<b>'+esc(cap(r.lesson))+'</b><br>':''}${isAbsent(r)?'Con nghỉ buổi này.':esc(dot(r.note))}</td></tr>`).join('')}
    </tbody></table>`:''}
    ${todos.length?'<h3>Dặn dò</h3><ul class="rp-ul">'+todos.map(x=>'<li>'+esc(dot(x))+'</li>').join('')+'</ul>':''}
    <div class="rp-sign"><div>Phụ huynh<br><small>(ký, ghi rõ họ tên)</small></div><div>Giáo viên<br><small>${esc(tn)}</small></div></div>
  </div>`;
}

function printReports(list) {
  if (Family.busy() || !teacherPass) return;
  list = (list || filteredGroups()).filter(g=>!g.blocked); if (!list.length) return toast('Chưa có dữ liệu để in.');
  $('printArea').innerHTML = list.map(reportHTML).join('');
  const title = list.length === 1 ? 'BaoCao_' + list[0].name + '_' + month.m : 'BaoCao_' + month.m;
  setTimeout(() => { if (APP && APP.print) APP.print(title); else window.print(); }, 120);
}
addEventListener('afterprint', () => { if (!APP) $('printArea').innerHTML = ''; });
function exportCSV(rows) {
  if (!rows || !rows.length) return toast('Chưa có dữ liệu.');
  const head = ['Ngày', 'Học sinh', 'Lớp', 'Giờ', 'Điểm danh', 'Thái độ', 'Bài tập', 'Nộp bài', 'Bài học', 'Trả Bài', 'Nhận xét', 'Dặn dò', 'Ghi chú GV', 'Trợ giảng', 'Trạng thái', 'Nhận xét tháng'];
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = rows.map(r => [vnDate(r.date), r.student, r.grade, r.slot, STATUS[r.status], r.att, r.hw, (HWS[r.hw_status] || '').slice(2), r.lesson, r.trabai, r.note, r.todo, r.teacher_note, r.ta,
    r.state === 'final' ? 'Đã xác nhận' : r.state === 'sent' ? 'Chờ xác nhận' : 'Nháp', month.evals['@dd2'+studentKey(r.student,r.grade)] || month.evals[norm(r.student)] || ''].map(q).join(','));
  const csv = '﻿' + [head.map(q).join(',')].concat(lines).join('\r\n'), name = 'DiemDanh_' + (month.m || todayISO()) + '.csv';
  if (APP && APP.saveFile) return APP.saveFile(name, 'text/csv', csv);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click();
}

// ----- học sinh -----
function renderStudentAdmin() {
  const q = fold($('sSearch').value), list = students.filter(s => !q || fold(s.name).includes(q)).sort(byGrade);
  $('sCount').textContent = '· ' + students.length + ' em';
  $('sList').innerHTML = list.map(s => `<div class="stu-row" data-name="${esc(s.name)}" data-manual="${s.source === 'manual' ? 1 : 0}">
      <div class="nm"><b>${esc(s.name)}</b><span class="muted">${s.source === 'manual' ? '✍️ Thêm tay' : '🔗 Web Trả Bài'}</span>
        <input data-sf="reminder" value="${esc(s.reminder || trabai.reminders[norm(s.name)] || '')}" placeholder="Lưu ý cho trợ giảng…" style="margin-top:6px"></div>
      <div><input data-sf="grade" aria-label="Lớp của ${esc(s.name)}" list="gradeList" value="${esc(s.grade)}"><button class="btn-sm btn-ghost" data-sact="hide" style="width:100%;margin-top:6px" title="Ẩn khỏi danh sách điểm danh">🙈 Ẩn</button></div>
    </div>`).join('') || '<div class="empty">Không có học sinh.</div>';
  $('sHidden').innerHTML = hiddenStudents.length ? `<details class="tl" style="margin-top:12px"><summary>Học sinh đã ẩn (${hiddenStudents.length})</summary>${hiddenStudents.map(s => `<div class="tl-row inline" style="justify-content:space-between"><span>${esc(s.name)} <span class="muted">${esc(s.grade)}</span></span><button class="btn-sm" data-unhide="${esc(s.name)}">Hiện lại</button></div>`).join('')}</details>` : '';
}
const sTimers = {};
$('sList').addEventListener('input', ev => {
  const row = ev.target.closest('.stu-row'), f = ev.target.dataset.sf; if (!row || !f) return;
  const name = row.dataset.name, s = stuOf(name); if (s) s[f] = ev.target.value;
  clearTimeout(sTimers[name]);
  sTimers[name] = setTimeout(async () => {
    try { await api('/api/teacher/student', { method: 'POST', body: { name, [f]: ev.target.value, manual: row.dataset.manual === '1' } }); LS.set('dd_students', students); toast('Đã lưu ' + name); }
    catch (e) { toast('Chưa lưu được: ' + e.message); }
  }, 800);
});
$('sList').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-sact=hide]'); if (!b) return;
  const name = b.closest('.stu-row').dataset.name;
  if (!await ask('Ẩn ' + name + '?', 'Em này sẽ không hiện trong danh sách điểm danh nữa (dữ liệu cũ vẫn giữ). Có thể hiện lại bất cứ lúc nào.', 'Ẩn')) return;
  try { await api('/api/teacher/student', { method: 'POST', body: { name, hidden: true } }); await loadStudents(false); renderStudentAdmin(); } catch (e) { toast(e.message); }
});
$('sHidden').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-unhide]'); if (!b) return;
  try { await api('/api/teacher/student', { method: 'POST', body: { name: b.dataset.unhide, hidden: false } }); await loadStudents(false); renderStudentAdmin(); } catch (e) { toast(e.message); }
});
$('sSearch').addEventListener('input', renderStudentAdmin);
async function addManualStudent() {
  const name = $('nsName').value.trim().replace(/\s+/g, ' '), grade = $('nsGrade').value.trim();
  if (!name || !grade) return toast('Nhập họ tên và lớp nhé.');
  if (stuOf(name)) return toast(name + ' đã có trong danh sách.');
  try {
    await api('/api/teacher/student', { method: 'POST', body: { name, grade, reminder: $('nsRemind').value.trim(), manual: true, hidden: false } });
    $('nsName').value = ''; $('nsRemind').value = ''; toast('Đã thêm ' + name);
    await loadStudents(false); renderStudentAdmin();
  } catch (e) { toast(e.message); }
}

// ----- cài đặt -----
let slotDraft = [];
async function renderSettings() {
  if (!setup) await loadStudents(false);   // máy mới: phải có cài đặt từ máy chủ rồi mới cho sửa, để khỏi lưu đè
  $('cfgTeacher').value = settings.teacherName || ''; $('cfgSchool').value = settings.school || ''; $('cfgPass').value = $('cfgTaPin').value = $('cfgTraBaiPin').value = '';
  renderSetupNotes();
  slotDraft = (settings.slots || []).slice(); renderSlots();
  $('appPromo').classList.toggle('hidden', !!APP);
}
function renderSetupNotes() {
  const s = setup || {}, put = (id, on, yes, no) => { $(id + 'Note').textContent = !setup ? '' : on ? yes : no; $(id).placeholder = on ? 'Để trống nếu giữ nguyên' : 'Chưa đặt'; };
  put('cfgTaPin', s.taPin, '✅ Đã đặt.', '⚠️ Chưa đặt: trợ giảng chưa vào được.');
  put('cfgTraBaiPin', s.trabaiPin, '✅ Đã đặt.', '⚠️ Chưa đặt: không lấy được học sinh mới.');
}
function renderSlots() { $('slotChips').innerHTML = slotDraft.map((s, i) => `<span class="slot-chip">${esc(s)}<button data-i="${i}" aria-label="Xóa">×</button></span>`).join('') || '<span class="muted">Chưa có khung giờ.</span>'; }
$('slotChips').addEventListener('click', ev => { const b = ev.target.closest('button[data-i]'); if (b) { slotDraft.splice(+b.dataset.i, 1); renderSlots(); } });
function addSlot() { const v = $('newSlot').value.trim(); if (!v) return; if (!slotDraft.includes(v)) slotDraft.push(v); $('newSlot').value = ''; renderSlots(); }
async function saveSettings() {
  if (!setup) { toast('Chưa tải được cài đặt từ máy chủ. Thử lại sau vài giây nhé.'); return; }
  const newPass = $('cfgPass').value.trim(), taPin = $('cfgTaPin').value.trim(), trabaiPin = $('cfgTraBaiPin').value.trim();
  try {
    const d = await api('/api/teacher/settings', { method: 'POST', body: { teacherName: $('cfgTeacher').value.trim(), school: $('cfgSchool').value.trim(), slots: slotDraft, newPass, taPin, trabaiPin } });
    settings = d.settings; LS.set('dd_settings', settings); buildLists();
    if (d.passChanged) { teacherPass = newPass; sessionStorage.setItem('dd_tpass', newPass); }
    toast(d.passChanged ? 'Đã lưu cài đặt và đổi mật khẩu.' : 'Đã lưu cài đặt.'); $('cfgPass').value = $('cfgTaPin').value = $('cfgTraBaiPin').value = '';
    if (taPin) LS.set('dd_tapin', taPin);
    setup = d.setup || setup; renderSetupNotes();
    if (trabaiPin) loadStudents(true);
  } catch (e) { toast(e.message); }
}
async function importLegacy() {
  if (!await ask('Nhập dữ liệu từ bản Apps Script cũ?', 'Các buổi đã có sẽ được bỏ qua, không bị trùng. Có thể mất khoảng 30 giây.', '📥 Nhập')) return;
  $('btnImport').disabled = true; $('importRes').textContent = 'Đang nhập…';
  try { const d = await api('/api/teacher/import-legacy', { method: 'POST', body: {} }); $('importRes').textContent = `✅ Đã nhập ${d.imported} buổi (bỏ qua ${d.skipped} buổi đã có).`; }
  catch (e) { $('importRes').textContent = '⚠️ ' + e.message; }
  $('btnImport').disabled = false;
}

// ---------------- nút Quay lại của app Android ----------------
window.appBack = () => {
  if ($('dlg').open) { $('dlgNo').click(); return true; }
  if (rec) { stopMic(); return true; }
  if (curTab === 'teacher') { showTab('ta'); return true; }
  return false;
};
window.appOnline = () => { flush(); syncAll(true); };

// ---------------- khởi động ----------------
(function init() {
  if (APP) document.body.classList.add('in-app');
  $('taDate').value = todayISO(); $('tDate').value = todayISO(); $('tMonthSel').value = todayISO().slice(0, 7); $('jMonth').value = todayISO().slice(0, 7);
  $('taName').value = LS.get('dd_ta', ''); $('taSlot').value = LS.get('dd_slot', '');
  $('taName').addEventListener('change', onTaName);
  $('taSlot').addEventListener('change', onSlotChange);
  // Xóa trống ô ngày hoặc tháng thì quay về hôm nay, để phiếu không bị ghi thiếu ngày.
  [['taDate', 10], ['tDate', 10], ['tMonthSel', 7], ['jMonth', 7]].forEach(([id, n]) => $(id).addEventListener('change', () => { if (!$(id).value) $(id).value = todayISO().slice(0, n); }));
  $('taDate').addEventListener('change', onTaDate);
  $('tDate').addEventListener('change', ()=>$('duplicates').replaceChildren());
  $('tDate').addEventListener('change', () => loadDay($('tDate').value, 'teacher'));
  $('tMonthSel').addEventListener('change', loadMonth);
  ['tFilter', 'tCls'].forEach(id => $(id).addEventListener('change', renderMonth));
  $('tStuSearch').addEventListener('input', renderMonth);
  $('jMonth').addEventListener('change', loadJournal);
  ['jCls', 'jState'].forEach(id => $(id).addEventListener('change', () => { jLimit = 60; renderJournal(); }));
  let jt; $('jSearch').addEventListener('input', () => { clearTimeout(jt); jt = setTimeout(() => { jLimit = 60; renderJournal(); }, 150); });
  $('clsSel').addEventListener('change', () => { LS.set('dd_cls', $('clsSel').value); renderTiles(); });
  let st; $('stuSearch').addEventListener('input', () => { clearTimeout(st); st = setTimeout(renderTiles, 120); });
  voiceLabel();
  if (teacherPass) $('tabT').textContent = '🔓 Giáo viên';
  if (!$('taName').value.trim()) toggleShift(true);
  buildLists(); renderShift(); renderTiles();
  loadStudents(false); loadTraBai(false); loadDay($('taDate').value, 'ta'); flush();
})();
