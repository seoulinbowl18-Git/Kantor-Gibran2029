'use strict';
// Jadwalkan ke Zernio: validasi postingan, susun permintaan per platform, dan ringkas hasilnya.
const { waktuWib } = require('./util');

const BATAS = { facebook: 5000, threads: 500 };
const NAMA = { facebook: 'Facebook', threads: 'Threads' };
const PLATFORMS = ['facebook', 'threads'];

// Kunci idempotensi tetap untuk postingan yang sama (platform, akun, jadwal, isi, media),
// jadi kiriman ulang mengembalikan post lama di Zernio, bukan membuat duplikat.
const fnv = (text, seed) => {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
};
const kunci = text => {
  const hex = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map(seed => fnv(text, seed)).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), '5' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
};

// posts: hasil sanitasi api/publish.js. akun: { facebook, threads }. Mengembalikan { siap, ditolak }.
// Threads bisa satu postingan (captionThreads) atau utas bersambung (utas: [bagian1, bagian2, ...]).
function siapkanPost(posts, akun, now = Date.now()) {
  const siap = [];
  const ditolak = [];
  posts.slice(0, 10).forEach((p, i) => {
    const hari = Number(p.hari) || i + 1;
    const tanggal = String(p.tanggal || '');
    const jam = String(p.jam || '');
    const waktu = Date.parse(tanggal + 'T' + jam + ':00+07:00');
    const mediaUrl = String(p.mediaUrl || '').trim();
    const platforms = Array.isArray(p.platforms) ? p.platforms : [];
    const utas = Array.isArray(p.utas) ? p.utas.map(t => String(t || '').trim()).filter(Boolean) : [];
    PLATFORMS.forEach(platform => {
      if (!platforms.includes(platform)) return;
      const pakaiUtas = platform === 'threads' && utas.length > 0;
      const content = pakaiUtas ? utas[0] : String((platform === 'facebook' ? p.captionFacebook : p.captionThreads) || '').trim();
      let alasan = '';
      if (!akun[platform]) alasan = 'Akun ' + NAMA[platform] + ' tidak ditemukan di Zernio.';
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !/^\d{2}:\d{2}$/.test(jam) || isNaN(waktu)) alasan = 'Tanggal atau jam tidak valid.';
      else if (waktu < now + 5 * 60000) alasan = 'Jadwal minimal 5 menit dari sekarang.';
      else if (!content) alasan = 'Caption kosong.';
      else if (pakaiUtas && utas.length < 2) alasan = 'Utas minimal 2 bagian.';
      else if (pakaiUtas && utas.length > 10) alasan = 'Utas maksimal 10 bagian.';
      else if (pakaiUtas && utas.some(t => t.length > BATAS.threads)) alasan = 'Ada bagian utas yang melebihi 500 karakter.';
      else if (content.length > BATAS[platform]) alasan = 'Caption melebihi ' + BATAS[platform] + ' karakter.';
      if (alasan) { ditolak.push({ hari, platform, tanggal, jam, alasan }); return; }

      const media = /^https:\/\//.test(mediaUrl) ? [{ type: /\.(mp4|mov|m4v)(\?|$)/i.test(mediaUrl) ? 'video' : 'image', url: mediaUrl }] : null;
      const entry = { platform, accountId: akun[platform] };
      const body = { content, platforms: [entry], scheduledFor: tanggal + 'T' + jam + ':00', timezone: 'Asia/Jakarta' };
      if (pakaiUtas) {
        // Utas: item pertama = postingan utama, berikutnya membalas berurutan. Media hanya di item pertama.
        entry.platformSpecificData = { threadItems: utas.map((t, k) => (k === 0 && media ? { content: t, mediaItems: media } : { content: t })) };
      } else if (media) body.mediaItems = media;
      siap.push({
        hari, platform, tanggal, jam, utas: pakaiUtas ? utas.length : 0, body,
        idempotencyKey: kunci(JSON.stringify([platform, akun[platform], body.scheduledFor, pakaiUtas ? utas : content, mediaUrl]))
      });
    });
  });
  return { siap, ditolak };
}

// Ubah balasan Zernio (hasil fetchJson) menjadi status satu postingan. 409 = sudah ada, dihitung terjadwal.
function hasilZernio(item, r) {
  const dasar = { hari: item.hari, platform: item.platform, tanggal: item.tanggal, jam: item.jam, utas: item.utas || 0 };
  if (r.status === 409) {
    const lama = r.data && r.data.details && r.data.details.existingPostId;
    return { ...dasar, ok: true, id: String(lama || ''), pesan: 'Sudah terjadwal sebelumnya' };
  }
  const post = (r.data && (r.data.post || r.data)) || {};
  const id = String(post._id || post.id || '');
  if (!r.ok) return { ...dasar, ok: false, id: '', pesan: (r.pesan || 'Zernio gagal').slice(0, 200) };
  if (!id) return { ...dasar, ok: false, id: '', pesan: 'Zernio tidak mengembalikan ID post.' };
  return { ...dasar, ok: true, id, pesan: 'Terjadwal' };
}

function ringkasJadwal({ hasil, ditolak, id = '', dashboardUrl = '', now = new Date() }) {
  const semua = hasil.concat(ditolak.map(d => ({ hari: d.hari, platform: d.platform, tanggal: d.tanggal, jam: d.jam, ok: false, id: '', pesan: d.alasan })));
  const ok = semua.filter(h => h.ok).length;
  const status = semua.length && ok === semua.length ? 'berhasil' : ok ? 'sebagian' : 'gagal';
  const label = { berhasil: '✅ Berhasil', sebagian: '⚠️ Sebagian', gagal: '❌ Gagal' }[status];
  const baris = [
    '*Penjadwalan Zernio — Gibran For 2029*',
    'Status: ' + label + ' (' + ok + ' dari ' + semua.length + ' terjadwal)',
    'Waktu: ' + waktuWib(now) + ' WIB',
    'ID laporan: #' + id,
    ''
  ];
  semua.slice().sort((a, b) => a.hari - b.hari).forEach(h => {
    baris.push('• Hari ' + h.hari + ' · ' + NAMA[h.platform] + (h.utas ? ' (utas ' + h.utas + ' bagian)' : '') + ' · ' + h.tanggal + ' ' + h.jam + ' WIB — ' + (h.ok ? '✅ ' : '❌ ') + h.pesan);
  });
  if (dashboardUrl) baris.push('', 'Cek antrean di dashboard Zernio. Dashboard kantor: ' + dashboardUrl);
  return { balasan: { status, hasil: semua, executionId: id }, waText: baris.join('\n') };
}

module.exports = { siapkanPost, hasilZernio, ringkasJadwal, kunci, PLATFORMS };
