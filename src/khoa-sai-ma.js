// Chặn dò mã: mỗi mạng chỉ được gõ sai 8 mã KHÁC NHAU trong 15 phút, quá thì khóa cả mã đúng.
// Đếm mã khác nhau nên máy còn nhớ mã cũ, tự gửi lại nhiều lần, chỉ tính một lần.
const MAX = 8, MS = 15 * 60 * 1000;
export const BANG_SAI_MA = 'CREATE TABLE IF NOT EXISTS sai_ma (mang TEXT NOT NULL, ma TEXT NOT NULL, luc INTEGER NOT NULL, PRIMARY KEY (mang, ma))';
export const BAO_KHOA = 'Gõ sai mã quá nhiều lần. Đợi 15 phút rồi thử lại, hoặc dùng mạng khác (4G).';

// Một nhà dùng IPv6 có cả dải /64, nên tính theo dải thay vì từng địa chỉ.
function network(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::'), left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':');
}
// Trộn mã thật vào trước khi băm: người xem được bảng cũng không đoán ngược ra mã đã gõ hay địa chỉ mạng.
async function mark(key, text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key + '\n' + text));
  return [...new Uint8Array(buf, 0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// key: mã thật. wrong: mã vừa gõ sai (để trống nếu gõ đúng hoặc chưa gõ). Trả về true khi mạng này đang bị khóa.
export async function biKhoa(db, req, key, wrong) {
  const now = Date.now(), net = await mark(key, network(req.headers.get('cf-connecting-ip') || ''));
  const count = 'SELECT COUNT(*) AS n FROM sai_ma WHERE mang=?1 AND luc>?2';
  if (!wrong) return (await db.prepare(count).bind(net, now - MS).first()).n >= MAX;
  // Đếm và ghi trong cùng một giao dịch, nên gửi nhiều mã cùng lúc cũng không lọt quá giới hạn.
  const [, before] = await db.batch([
    db.prepare('DELETE FROM sai_ma WHERE luc<=?').bind(now - MS),
    db.prepare(count).bind(net, now - MS),
    db.prepare('INSERT INTO sai_ma(mang,ma,luc) SELECT ?1,?3,?4 WHERE (' + count + ')<' + MAX + ' ON CONFLICT DO NOTHING').bind(net, now - MS, await mark(key, wrong), now),
  ]);
  return before.results[0].n >= MAX;
}
