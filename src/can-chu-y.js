// Tìm học sinh cần cô để ý, từ các phiếu điểm danh gần đây. Chỉ đọc, không tự nhắn ai.
const vang = r => r.status === 'absent' || r.status === 'excused';
const tb = list => list.reduce((a, b) => a + b, 0) / list.length;
const key = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const so = v => typeof v === 'number' && Number.isFinite(v);
const lam = x => String(Math.round(x * 10) / 10).replace('.', ',');   // 8,4

// rows: phiếu [{student, account_id, grade, date, status, att, hw, hw_status}]; today: yyyy-mm-dd; hidden: tên đã ẩn.
export function canChuY(rows, { today, hidden = [], lauNgay = 14 }) {
  const an = new Set(hidden.map(key)), em = new Map(), lop = new Map();
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!lop.has(r.grade)) lop.set(r.grade, new Set());
    lop.get(r.grade).add(r.date);
    if (an.has(key(r.student))) continue;
    const k = r.account_id || key(r.student);
    if (!em.has(k)) em.set(k, []);
    em.get(k).push(r);
  }
  const moc = new Date(Date.parse(today) - lauNgay * 864e5).toISOString().slice(0, 10), out = [];
  for (const list of em.values()) {
    const last = list.at(-1), reasons = [];
    const add = (kind, weight, text, more = {}) => reasons.push({ kind, weight, text, ...more });

    const nghi = list.slice(list.findLastIndex(r => !vang(r)) + 1);
    if (nghi.length >= 2) {
      const khongPhep = nghi.filter(r => r.status === 'absent').length;
      add('vang', 10 * nghi.length + 5 * khongPhep, `Nghỉ ${nghi.length} buổi liền${khongPhep ? `, ${khongPhep} buổi không phép` : ''}`, { n: nghi.length, khongPhep, dates: nghi.map(r => r.date) });
    }
    const den = list.filter(r => !vang(r));
    const khong = den.slice(den.findLastIndex(r => r.hw_status !== 'none') + 1);
    if (khong.length >= 2) add('khong-lam-bai', 8 * khong.length, `Không làm bài ${khong.length} buổi liền`, { n: khong.length, dates: khong.map(r => r.date) });
    const hw = den.map(r => r.hw).filter(so);
    if (hw.length >= 6) {
      const gan = tb(hw.slice(-3)), truoc = tb(hw.slice(0, -3));
      if (truoc - gan >= 2) add('diem-giam', 9, `Điểm bài tập giảm từ ${lam(truoc)} còn ${lam(gan)}`, { from: lam(truoc), to: lam(gan) });
    }
    const att = den.map(r => r.att).filter(so).slice(-3);
    if (att.length === 3 && tb(att) <= 5) add('thai-do', 9, `Thái độ 3 buổi gần đây trung bình ${lam(tb(att))}`, { avg: lam(tb(att)) });
    const tre = den.slice(-6).filter(r => r.status === 'late').length;
    if (tre >= 3) add('di-tre', 6, `Đi trễ ${tre} trong ${Math.min(6, den.length)} buổi gần đây`, { n: tre });
    // Lớp vẫn học mà em không có phiếu nào: có thể đã nghỉ hẳn hoặc trợ giảng quên ghi.
    const lopHoc = [...lop.get(last.grade)].filter(d => d > last.date).length;
    if (last.date < moc && lopHoc >= 2) add('lau-khong-gap', 12, `Không có phiếu từ ngày ${last.date.split('-').reverse().slice(0, 2).join('/')}, lớp đã học thêm ${lopHoc} buổi`, { since: last.date, n: lopHoc });

    if (reasons.length) out.push({ student: last.student, grade: last.grade || '', last: last.date, reasons });
  }
  const nang = x => x.reasons.reduce((s, r) => s + r.weight, 0);
  return out.sort((a, b) => nang(b) - nang(a) || a.student.localeCompare(b.student, 'vi'));
}
