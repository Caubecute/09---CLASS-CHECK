// Chạy: npm install && npm test. Worker và D1 chạy tại máy; Web Trả Bài là máy chủ giả.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTestHarness } from 'wrangler';

import { canChuY } from '../src/can-chu-y.js';

const PASS = 'mat-khau-gv', TA = 'ma-tro-giang', TB = 'pin-tra-bai';
let roster, seen, scores;
const trabai = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const url = new URL(req.url, 'http://x');
  let out = { ok: false, error: 'Hãy dùng POST get3DClassroomSync với xác thực giáo viên.' };
  if (url.searchParams.get('api') === 'attendance') out = { publicLogs: [], trabaiBundle: { studentProgressMap: { x: { name: 'Từ link cũ', submissions: [] } } } };
  if (req.method === 'POST') { const b = JSON.parse(body); seen.push(b); out = b.pin === TB && b.action === 'get3DClassroomSync' ? { ok: true, students: roster } : b.pin === TB && b.action === 'getDiemDanh' ? { ok: true, ...scores } : { ok: false, error: 'Sai mã PIN.' }; }
  res.end(JSON.stringify(out));
});
const start = async secrets => {
  const url = 'http://127.0.0.1:' + trabai.address().port + '/exec';
  const s = createTestHarness({ workers: [{ configPath: new URL('../wrangler.toml', import.meta.url), secrets, vars: { TRABAI_URL: url, EDUCHECK_URL: url } }] });
  await s.listen();
  s.api = async (path, { method = 'GET', body, pass, ta, ip = '1.1.1.1' } = {}) => {
    const headers = { 'content-type': 'application/json', 'cf-connecting-ip': ip }; if (pass) headers['x-teacher-pass'] = pass; if (ta) headers['x-ta-pin'] = ta;
    const r = await s.fetch(path, { method, headers, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) };
  };
  return s;
};
let s;
before(async () => { await new Promise(r => trabai.listen(0, '127.0.0.1', r)); s = await start({ TEACHER_PASS: PASS }); });
after(async () => { await s.close(); trabai.close(); });
beforeEach(() => { roster = [{ name: 'An', grade: 'Lớp 8' }]; seen = []; scores = { lessons: [], results: [] }; });
const records = [{ id: 'r1', date: '2026-12-30', student: 'An' }];
const settings = (srv, body) => srv.api('/api/teacher/settings', { method: 'POST', pass: PASS, body });

test('chưa đặt mã trợ giảng: người ngoài không xem, không ghi được gì; giáo viên vẫn dùng được', async () => {
  for (const [path, opt] of [['/api/students'], ['/api/trabai'], ['/api/day?date=2026-12-30'], ['/api/records', { method: 'POST', body: { records } }], ['/api/records/r1', { method: 'DELETE' }], ['/api/day/send', { method: 'POST', body: { date: '2026-12-30' } }]]) {
    const r = await s.api(path, opt);
    assert.equal(r.status, 401, path); assert.equal(r.code, 'TA_PIN_UNSET'); assert.equal(r.students, undefined);
  }
  assert.equal((await s.api('/api/ping')).ok, true);
  assert.equal((await s.api('/api/records', { method: 'POST', pass: PASS, body: { records } })).results[0].ok, true);
});

test('giáo viên đặt mã trợ giảng trong Cài đặt thì trợ giảng vào được bằng mã đó', async () => {
  assert.equal((await settings(s, { taPin: 'ab' })).status, 400);
  assert.equal((await settings(s, { taPin: TA })).ok, true);
  for (const ta of [undefined, 'sai']) { const r = await s.api('/api/day?date=2026-12-30', { ta }); assert.equal(r.status, 401); assert.equal(r.code, 'TA_PIN_WRONG'); }
  assert.equal((await s.api('/api/day?date=2026-12-30', { ta: TA })).records.length, 1);
  assert.equal((await s.api('/api/teacher/month?month=2026-12', { ta: TA })).status, 401);
});

test('lấy được học sinh mới từ Web Trả Bài bằng PIN, không đưa PIN lên link', async () => {
  let r = await s.api('/api/students?refresh=1', { pass: PASS });
  assert.match(r.warning, /PIN Web Trả Bài/); assert.equal(r.setup.trabaiPin, false); assert.equal(r.setup.taPin, true);
  await settings(s, { trabaiPin: 'sai-pin' });
  assert.match((await s.api('/api/students?refresh=1', { pass: PASS })).warning, /Sai mã PIN/);
  await settings(s, { trabaiPin: TB });
  r = await s.api('/api/students?refresh=1', { pass: PASS });
  assert.equal(r.warning, ''); assert.deepEqual(r.students.map(x => x.name), ['An']); assert.equal(r.setup.trabaiPin, true);
  roster.push({ name: 'Bình', grade: 'Lớp 9' });
  r = await s.api('/api/students?refresh=1', { ta: TA });
  assert.deepEqual(r.students.map(x => x.name), ['An', 'Bình']); assert.equal(r.setup, undefined);
  assert(!JSON.stringify(r).includes(TB)); assert.equal(seen.at(-1).pin, TB);
});

test('để trống mã trong Cài đặt thì giữ mã đang dùng', async () => {
  assert.equal((await settings(s, { teacherName: 'Cô Nghi', taPin: '', trabaiPin: '', newPass: '' })).ok, true);
  const r = await s.api('/api/students', { ta: TA });
  assert.equal(r.ok, true); assert.equal(r.settings.teacherName, 'Cô Nghi');
});

test('mật khẩu cũ đã lộ không dùng được và không đặt lại được', async () => {
  const login = (srv, pass) => srv.api('/api/teacher/login', { method: 'POST', body: { pass } });
  assert.equal((await login(s, '130213')).status, 401);
  assert.equal((await login(s, PASS)).ok, true);
  assert.equal((await settings(s, { newPass: '130213', teacherName: 'Không lưu' })).status, 400);
  assert.equal((await s.api('/api/students', { ta: TA })).settings.teacherName, 'Cô Nghi');
  for (const secrets of [{}, { TEACHER_PASS: '130213' }]) {
    const bare = await start(secrets);
    try {
      for (const p of ['130213', '', undefined]) { const r = await login(bare, p); assert.equal(r.status, 401); assert.match(r.message, /Chưa đặt mật khẩu/); }
      assert.equal((await bare.api('/api/teacher/month?month=2026-12', { pass: '130213' })).status, 401);
    } finally { await bare.close(); }
  }
});

test('bài học và điểm lấy từ Web Trả Bài bằng PIN, không dùng link điểm danh cũ', async () => {
  scores = { lessons: [{ grade: 'Lớp 8', label: 'Unit 1', date: '2026-12-30', kind: 'vocab', n: 20 }, { grade: 'Lớp 8', label: 'Đề 1', date: '2026-12-29', kind: 'exam', n: 40 }],
    results: [...Array.from({ length: 30 }, (_, i) => ({ name: 'An', date: '30/12/2026', lesson: 'Bài ' + i, part: 'Trắc nghiệm', score: 7, total: 8, wrong: 'read' })), { name: ' BÌNH ', date: '30/12/2026', lesson: 'Unit 1', part: '', score: 0, total: 0, wrong: '' }] };
  const r = await s.api('/api/trabai?refresh=1', { ta: TA });
  assert.equal(r.warning, undefined); assert.deepEqual(r.lessons, scores.lessons);
  assert.equal(r.progress.an.length, 25);
  assert.deepEqual(r.progress.an.at(-1), { date: '30/12/2026', lesson: 'Bài 29', part: 'Trắc nghiệm', score: 7, total: 8, s10: 9, wrong: 'read' });
  assert.equal(r.progress['bình'][0].s10, 0); assert(!JSON.stringify(r).includes('Từ link cũ')); assert(!JSON.stringify(r).includes(TB));
  assert.equal(seen.at(-1).action, 'getDiemDanh');
});

test('Web Trả Bài từ chối thì giữ điểm đã lưu và báo lý do', async () => {
  await settings(s, { trabaiPin: 'sai-pin' });
  const r = await s.api('/api/trabai?refresh=1', { ta: TA });
  assert.match(r.warning, /Sai mã PIN/); assert.equal(r.progress.an.length, 25);
  await settings(s, { trabaiPin: TB });
});

test('gõ sai 8 mã khác nhau thì mạng đó bị khóa, dò qua đường nào cũng tính', async () => {
  const ip = '5.5.5.5', login = p => s.api('/api/teacher/login', { method: 'POST', body: { pass: p }, ip });
  for (let i = 0; i < 3; i++) assert.equal((await login('gv-' + i)).status, 401);
  for (let i = 0; i < 3; i++) assert.equal((await s.api('/api/students', { ta: 'tg-' + i, ip })).code, 'TA_PIN_WRONG');
  for (let i = 0; i < 2; i++) assert.equal((await s.api('/api/teacher/month?month=2026-12', { pass: 'dau-' + i, ip })).status, 401);
  for (const r of [await login('gv-khac'), await login(PASS), await s.api('/api/students', { ta: TA, ip }), await s.api('/api/teacher/month?month=2026-12', { pass: PASS, ip })]) {
    assert.equal(r.status, 429); assert.equal(r.code, 'LOCKED'); assert.match(r.message, /quá nhiều lần/); assert.equal(r.students, undefined);
  }
  assert.equal((await s.api('/api/students', { ta: TA, ip: '6.6.6.6' })).ok, true);
});

test('máy trợ giảng còn nhớ mật khẩu giáo viên cũ vẫn làm việc bình thường', async () => {
  for (let i = 0; i < 20; i++) assert.equal((await s.api('/api/day?date=2026-12-30', { ta: TA, pass: 'mat-khau-cu', ip: '7.7.7.7' })).ok, true);
});

// ---------- Học sinh cần chú ý ----------
const buoi = (student, date, x = {}) => ({ student, date, grade: 'Lớp 8', status: 'present', att: 8, hw: 8, hw_status: 'done', ...x });
const d = n => new Date(Date.UTC(2026, 11, 31) - n * 864e5).toISOString().slice(0, 10);
const chuY = (rows, opt = {}) => canChuY(rows, { today: d(0), ...opt }).map(x => [x.student, ...x.reasons.map(r => r.kind)]);

test('nghỉ liên tiếp từ 2 buổi thì báo, đã đi học lại thì thôi', () => {
  const vang = { status: 'absent', att: null, hw: null };
  assert.deepEqual(chuY([buoi('An', d(9)), buoi('An', d(6), vang), buoi('An', d(3), vang)]), [['An', 'vang']]);
  assert.deepEqual(chuY([buoi('An', d(9), vang), buoi('An', d(6), vang), buoi('An', d(3))]), []);
  assert.deepEqual(chuY([buoi('An', d(3), vang)]), []);
  const [x] = canChuY([buoi('An', d(6), vang), buoi('An', d(3), { ...vang, status: 'excused' })], { today: d(0) });
  assert.equal(x.reasons[0].n, 2); assert.deepEqual(x.reasons[0].dates, [d(6), d(3)]); assert.equal(x.reasons[0].khongPhep, 1);
});
test('không làm bài 2 buổi liền, điểm bài tập tụt, thái độ thấp, đi trễ nhiều', () => {
  assert.deepEqual(chuY([buoi('An', d(6), { hw_status: 'none', hw: 7 }), buoi('An', d(3), { hw_status: 'none', hw: 7 })]), [['An', 'khong-lam-bai']]);
  assert.deepEqual(chuY([9, 9, 9, 6, 6, 6].map((hw, i) => buoi('An', d(20 - i * 3), { hw }))), [['An', 'diem-giam']]);
  assert.deepEqual(chuY([9, 9, 9, 8, 8, 8].map((hw, i) => buoi('An', d(20 - i * 3), { hw }))), []);
  assert.deepEqual(chuY([4, 5, 5].map((att, i) => buoi('An', d(9 - i * 3), { att }))), [['An', 'thai-do']]);
  assert.deepEqual(chuY([0, 1, 2].map(i => buoi('An', d(9 - i * 3), { status: 'late' }))), [['An', 'di-tre']]);
});
test('số lẻ viết kiểu Việt Nam', () => {
  assert.equal(canChuY([9, 9, 8, 6, 6, 5].map((hw, i) => buoi('An', d(20 - i * 3), { hw })), { today: d(0) })[0].reasons[0].text, 'Điểm bài tập giảm từ 8,7 còn 5,7');
});
test('lâu không có phiếu nào trong khi lớp vẫn học thì báo; em nặng xếp trước', () => {
  const rows = [buoi('An', d(30)), buoi('An', d(27)), ...[20, 13, 6, 2].map(n => buoi('Bình', d(n))), buoi('Chi', d(6), { status: 'absent' }), buoi('Chi', d(4), { status: 'absent' }), buoi('Chi', d(2), { status: 'absent' })];
  assert.deepEqual(chuY(rows), [['Chi', 'vang'], ['An', 'lau-khong-gap']]);
  assert.deepEqual(chuY(rows, { hidden: ['an'] }), [['Chi', 'vang']]);
});
test('hai em trùng tên không bị gộp; dữ liệu trống không lỗi', () => {
  const v = { status: 'absent' };
  assert.deepEqual(chuY([buoi('An', d(6), { ...v, account_id: 'a' }), buoi('An', d(3), { ...v, account_id: 'b' })]), []);
  assert.deepEqual(chuY([]), []);
});
test('chỉ giáo viên xem được danh sách cần chú ý', async () => {
  const hom = new Date(Date.now() + 7 * 36e5), ngay = n => new Date(hom - n * 864e5).toISOString().slice(0, 10);
  const recs = [5, 3].map((n, i) => ({ id: 'cy' + i, date: ngay(n), student: 'Em Vắng', grade: 'Lớp 8', status: 'absent' }));
  assert.equal((await s.api('/api/records', { method: 'POST', pass: PASS, body: { records: recs } })).results.every(x => x.ok), true);
  assert.equal((await s.api('/api/teacher/attention', { ta: TA })).status, 401);
  const r = await s.api('/api/teacher/attention', { pass: PASS });
  assert.equal(r.ok, true); assert.deepEqual(r.list.filter(x => x.student === 'Em Vắng').map(x => x.reasons.map(y => y.kind)), [['vang']]);
});
