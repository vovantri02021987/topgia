// Đọc file xlsx JST "Quản lý phiếu phát hàng" trong Web Worker của trình duyệt (file không gửi lên máy chủ).
// Chỉ giữ các cột cần cho chốt ca; không đọc tên, địa chỉ, số điện thoại, mã số thuế người nhận.
const KDPP = ['KD online - FANI', 'Kênh MT'];
// Đọc file xlsx JST "Quản lý phiếu phát hàng" ngay trong trình duyệt, chỉ giữ cột cần, gộp theo đơn.
const WANT = { 'Trạng thái': 'st', 'Đơn vị vận chuyển': 'dv', 'Tình trạng vận chuyển': 'vc', 'Mã đơn hàng nội bộ': 'id', 'Tên cửa hàng': 'shop', 'Kho': 'kho', 'Ngày tạo': 'tao', 'Ngày xuất kho': 'xuat', 'Số lượng sản phẩm': 'sl' };
const KHO = 'Kho Tổng miền Nam 1';
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const de = (s) => (s.indexOf('&') < 0 ? s : s.replace(/&(#[xX]?[0-9a-fA-F]+|\w+);/g, (m, c) => c[0] === '#' ? String.fromCodePoint(c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : +c.slice(1)) : (ENT[c] ?? m)));

async function zipEntries(file) {
  const tl = Math.min(file.size, 66000);
  const tail = new DataView(await file.slice(file.size - tl).arrayBuffer());
  let e = -1;
  for (let i = tl - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('File không phải xlsx.');
  const n = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), off = tail.getUint32(e + 16, true);
  const cd = new DataView(await file.slice(off, off + size).arrayBuffer());
  const td = new TextDecoder(), out = {};
  let p = 0;
  for (let k = 0; k < n && p + 46 <= cd.byteLength; k++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    const name = td.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
    let csize = cd.getUint32(p + 20, true), usize = cd.getUint32(p + 24, true), off = cd.getUint32(p + 42, true);
    const F = 0xffffffff;
    if (csize === F || usize === F || off === F) {
      let q = p + 46 + nl; const qe = q + xl;
      while (q + 4 <= qe) {
        const tag = cd.getUint16(q, true), len = cd.getUint16(q + 2, true);
        if (tag === 1) {
          let z = q + 4; const u64 = () => { const v = Number(cd.getBigUint64(z, true)); z += 8; return v; };
          if (usize === F) usize = u64();
          if (csize === F) csize = u64();
          if (off === F) off = u64();
          break;
        }
        q += 4 + len;
      }
    }
    out[name] = { method: cd.getUint16(p + 10, true), csize, off };
    p += 46 + nl + xl + cl;
  }
  return out;
}

async function entryText(file, en, onBytes) {
  const h = new DataView(await file.slice(en.off, en.off + 30).arrayBuffer());
  const start = en.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  let s = file.slice(start, start + en.csize).stream();
  if (onBytes) s = s.pipeThrough(new TransformStream({ transform(ch, c) { onBytes(ch.byteLength); c.enqueue(ch); } }));
  if (en.method === 8) s = s.pipeThrough(new DecompressionStream('deflate-raw'));
  else if (en.method !== 0) throw new Error('Kiểu nén không hỗ trợ.');
  return s.pipeThrough(new TextDecoderStream());
}

async function rd(r) {
  try { return await r.read(); }
  catch (e) { if (/junk/i.test(String(e && e.message || e))) return { value: undefined, done: true }; throw e; }
}

async function readShared(file, en) {
  const sst = [];
  if (!en) return sst;
  const r = (await entryText(file, en)).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await rd(r);
    if (value) buf += value;
    const cut = done ? buf.length : buf.lastIndexOf('</si>') + 5;
    if (cut > 4) {
      const seg = buf.slice(0, cut); buf = buf.slice(cut);
      for (const m of seg.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
        let t = ''; for (const x of m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)) t += x[1];
        sst.push(de(t));
      }
    }
    if (done) break;
  }
  return sst;
}

function cellVal(attrs, inner, sst) {
  if (inner === undefined) return '';
  if (/t="s"/.test(attrs)) { const v = /<v>([^<]*)<\/v>/.exec(inner); return v ? (sst[+v[1]] ?? '') : ''; }
  if (inner.indexOf('<t') >= 0) { let t = ''; for (const x of inner.matchAll(/<t[^>]*>([^<]*)<\/t>/g)) t += x[1]; return de(t); }
  const v = /<v>([^<]*)<\/v>/.exec(inner); return v ? de(v[1]) : '';
}

// Trả về { orders: [[id, st, vc, dv, kdpp, tao, xuat, sl], ...], rows, khac_kho, cols_thieu }
async function parseJst(file, progress) {
  const en = await zipEntries(file);
  const sheetName = Object.keys(en).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) throw new Error('Không tìm thấy trang tính trong file.');
  const sst = await readShared(file, en['xl/sharedStrings.xml']);
  const total = en[sheetName].csize; let got = 0, last = 0;
  const r = (await entryText(file, en[sheetName], (b) => { got += b; if (progress && got - last > 2e6) { last = got; progress(got / total); } })).getReader();
  const cellRe = /<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let col = null, need = 0, buf = '', curRow = null, cur = {}, rows = 0, otherKho = 0;
  const M = new Map();
  const flush = () => {
    if (curRow === null) return;
    if (!col) {
      col = {};
      for (const [L, v] of Object.entries(cur)) if (WANT[v]) col[L] = WANT[v];
      need = Object.values(col);
      const miss = Object.values(WANT).filter((k) => !need.includes(k));
      if (miss.includes('id') || miss.includes('st') || miss.includes('tao')) throw new Error('File thiếu cột ' + Object.keys(WANT).filter((k) => miss.includes(WANT[k])).join(', ') + '. Hãy xuất từ Quản lý phiếu phát hàng, tab Toàn bộ.');
      parseJst.miss = miss;
    } else {
      const o = {}; for (const L in cur) if (col[L]) o[col[L]] = cur[L];
      if (o.id) {
        rows++;
        if (o.kho && o.kho !== KHO) { otherKho++; }
        else {
          const sl = +o.sl || 0, ex = M.get(o.id);
          if (ex) ex[7] += sl;
          else M.set(o.id, [o.id, o.st || '', o.vc || '', o.dv || '', (KDPP.indexOf(o.shop) >= 0 ? o.shop : ''), o.tao || '', o.xuat || '', sl]);
        }
      }
    }
    cur = {};
  };
  for (;;) {
    const { value, done } = await rd(r);
    if (value) buf += value;
    const cut = done ? buf.length : buf.lastIndexOf('</c>') + 4;
    if (cut > 3) {
      const seg = buf.slice(0, cut); buf = buf.slice(cut);
      cellRe.lastIndex = 0; let m;
      while ((m = cellRe.exec(seg))) {
        if (m[2] !== curRow) { flush(); curRow = m[2]; }
        if (!col || col[m[1]]) cur[m[1]] = cellVal(m[3], m[4], sst);
      }
    }
    if (done) break;
  }
  flush();
  if (progress) progress(1);
  return { orders: [...M.values()], rows, khac_kho: otherKho, cols_thieu: parseJst.miss || [] };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined' && typeof module === 'undefined') {
  self.onmessage = async (e) => {
    try {
      const res = await parseJst(e.data, (f) => self.postMessage({ p: f }));
      self.postMessage({ ok: res });
    } catch (err) { self.postMessage({ err: String(err && err.message || err) }); }
  };
}
if (typeof module !== 'undefined') module.exports = { parseJst };
