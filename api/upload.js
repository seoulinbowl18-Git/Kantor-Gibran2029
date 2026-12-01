'use strict';
// Unggah foto milik sendiri ke penyimpanan Zernio agar bisa dilampirkan di postingan.
const { send, guard } = require('./_lib');
const { unggahZernio, idLaporan } = require('../lib/util');

const MAX_BASE64 = 4000000; // foto dikecilkan di browser; batas ini menjaga body di bawah limit 4,5 MB Vercel
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

module.exports = async (req, res) => {
  if (guard(req, res, ['ZERNIO_API_KEY'])) return;
  const g = req.body?.gambar || {};
  if (typeof g.data !== 'string' || !g.data || !EXT[g.mimeType]) return send(res, 400, { error: 'Pilih foto JPG, PNG, atau WebP.' });
  if (g.data.length > MAX_BASE64) return send(res, 413, { error: 'Foto terlalu besar. Pakai foto di bawah 3 MB.' });

  const id = idLaporan();
  const r = await unggahZernio(Buffer.from(g.data.replace(/^data:[^,]+,/, ''), 'base64'), g.mimeType, `relawan-${id.toLowerCase()}.${EXT[g.mimeType]}`);
  if (!r.ok) {
    console.error(`[upload #${id}] ${r.pesan}`);
    return send(res, 200, { ok: false, pesan: r.pesan });
  }
  return send(res, 200, { ok: true, url: r.url });
};
