'use strict';
const { send, guard } = require('./_lib');
const { env, zernio, kirimWa, idLaporan, akunZernio } = require('../lib/util');
const { siapkanPost, hasilZernio, ringkasJadwal, PLATFORMS } = require('../lib/jadwal');

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

module.exports = async (req, res) => {
  if (guard(req, res, ['ZERNIO_API_KEY'])) return;
  // Konten politik wajib dicek manusia sebelum dijadwalkan.
  if (req.body?.konfirmasiCekFakta !== true) return send(res, 400, { error: 'Centang konfirmasi bahwa fakta dan isi sudah dicek sebelum menjadwalkan.' });
  const raw = Array.isArray(req.body?.posts) ? req.body.posts : [];
  if (!raw.length || raw.length > 10) return send(res, 400, { error: 'Kirim 1 sampai 10 postingan.' });

  const posts = raw.map(p => ({
    hari: Number.isInteger(p?.hari) ? p.hari : 0,
    tanggal: /^\d{4}-\d{2}-\d{2}$/.test(p?.tanggal) ? p.tanggal : '',
    jam: /^([01]\d|2[0-3]):[0-5]\d$/.test(p?.jam) ? p.jam : '',
    platforms: Array.isArray(p?.platforms) ? PLATFORMS.filter(x => p.platforms.includes(x)) : [],
    captionFacebook: text(p?.captionFacebook, 5000),
    captionThreads: text(p?.captionThreads, 500),
    utas: Array.isArray(p?.utas) ? p.utas.slice(0, 10).map(t => text(t, 600)).filter(Boolean) : [],
    mediaUrl: /^https:\/\/\S+$/.test(p?.mediaUrl || '') ? text(p.mediaUrl, 1000) : ''
  }));
  if (posts.some(p => !p.hari || !p.tanggal || !p.jam || !p.platforms.length)) {
    return send(res, 400, { error: 'Setiap postingan butuh hari, tanggal, jam (HH:MM), dan minimal satu platform.' });
  }

  const id = idLaporan();
  const { akun, pesan } = await akunZernio(PLATFORMS);
  if (pesan) console.error(`[publish #${id}] ${pesan}`);
  const { siap, ditolak } = siapkanPost(posts, akun);
  const hasil = [];
  for (const item of siap) { // berurutan agar tidak membebani batas permintaan Zernio
    const r = await zernio('/v1/posts', { body: item.body, headers: { 'Idempotency-Key': item.idempotencyKey } });
    if (!r.ok && r.status !== 409) console.error(`[publish #${id}] ${item.platform} hari ${item.hari}: ${r.pesan}`);
    hasil.push(hasilZernio(item, r));
  }
  const { balasan, waText } = ringkasJadwal({ hasil, ditolak, id, dashboardUrl: env('DASHBOARD_URL') });
  balasan.wa = await kirimWa(waText);
  return send(res, 200, balasan);
};
