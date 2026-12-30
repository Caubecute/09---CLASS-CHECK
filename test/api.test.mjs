// Chạy: npm install && npm test. Worker và D1 chạy tại máy; Web Trả Bài là máy chủ giả.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTestHarness } from 'wrangler';

const PASS = 'mat-khau-gv', TA = 'ma-tro-giang', TB = 'pin-tra-bai';
let roster, seen;
const trabai = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const url = new URL(req.url, 'http://x');
  let out = { ok: false, error: 'Hãy dùng POST get3DClassroomSync với xác thực giáo viên.' };
  if (url.searchParams.get('api') === 'attendance') out = { publicLogs: [], trabaiBundle: {} };
  if (req.method === 'POST') { const b = JSON.parse(body); seen.push(b); out = b.pin === TB && b.action === 'get3DClassroomSync' ? { ok: true, students: roster } : { ok: false, error: 'Sai mã PIN.' }; }
  res.end(JSON.stringify(out));
});
const start = async secrets => {
  const url = 'http://127.0.0.1:' + trabai.address().port + '/exec';
  const s = createTestHarness({ workers: [{ configPath: new URL('../wrangler.toml', import.meta.url), secrets, vars: { TRABAI_URL: url, EDUCHECK_URL: url } }] });
  await s.listen();
  s.api = async (path, { method = 'GET', body, pass, ta } = {}) => {
    const headers = { 'content-type': 'application/json' }; if (pass) headers['x-teacher-pass'] = pass; if (ta) headers['x-ta-pin'] = ta;
    const r = await s.fetch(path, { method, headers, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) };
  };
  return s;
};
let s;
before(async () => { await new Promise(r => trabai.listen(0, '127.0.0.1', r)); s = await start({ TEACHER_PASS: PASS }); });
after(async () => { await s.close(); trabai.close(); });
beforeEach(() => { roster = [{ name: 'An', grade: 'Lớp 8' }]; seen = []; });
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
