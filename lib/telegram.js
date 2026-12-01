'use strict';
// Bot Telegram Koordinator: parsing perintah, format draf, dan pembacaan ulang draf dari teks pesan.
// Tanpa database: isi draf dibaca lagi dari teks pesan Telegram yang dibalas atau yang tombolnya ditekan.

const PENANDA = { facebook: '— FACEBOOK —', threads: '— THREADS —' };
const NAMA = { facebook: 'Facebook', threads: 'Threads' };
const BATAS_PESAN = 4096; // batas teks satu pesan Telegram

// "/jadwal@NamaBot 2026-12-02 19:00" -> { cmd: 'jadwal', args: '2026-12-02 19:00' }
function bacaPerintah(text) {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(String(text || '').trim());
  return m ? { cmd: m[1].toLowerCase(), args: (m[2] || '').trim() } : null;
}

// Tanggal hari ini (WIB) + n hari, format YYYY-MM-DD.
function tanggalWib(n = 0, now = Date.now()) {
  return new Date(now + 7 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
}

// Argumen /jadwal: "<tanggal> <jam> [fb|threads|semua]". Tanggal boleh YYYY-MM-DD, DD-MM-YYYY, "besok", "lusa", "hariini".
// Kata pengisi seperti "jam", "pukul", "WIB", "tanggal" diabaikan; "hari ini" boleh pakai spasi.
function bacaJadwal(args, now = Date.now()) {
  const kata = String(args || '').toLowerCase()
    .replace(/hari\s+ini/g, 'hariini')
    .split(/[\s,]+/)
    .filter(k => k && !['jam', 'pukul', 'pkl', 'wib', 'tanggal', 'tgl'].includes(k));
  let tanggal = '';
  let jam = '';
  let platforms = ['facebook', 'threads'];
  for (const k of kata) {
    let m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k))) tanggal = `${m[1]}-${m[2]}-${m[3]}`;
    else if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(k))) tanggal = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    else if (k === 'hariini') tanggal = tanggalWib(0, now);
    else if (k === 'besok') tanggal = tanggalWib(1, now);
    else if (k === 'lusa') tanggal = tanggalWib(2, now);
    else if ((m = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(k))) jam = `${m[1].padStart(2, '0')}:${m[2]}`;
    else if (['fb', 'facebook'].includes(k)) platforms = ['facebook'];
    else if (['threads', 'th'].includes(k)) platforms = ['threads'];
    else if (k === 'semua') platforms = ['facebook', 'threads'];
    else return { galat: `Tidak paham "${k}".` };
  }
  if (!tanggal || !jam) return { galat: 'Tanggal dan jam wajib diisi.' };
  const waktu = Date.parse(`${tanggal}T${jam}:00+07:00`);
  if (isNaN(waktu)) return { galat: 'Tanggal tidak valid.' };
  if (waktu < now + 5 * 60000) return { galat: 'Jadwal minimal 5 menit dari sekarang.' };
  return { tanggal, jam, platforms };
}

// Ambil caption dari teks pesan draf/konfirmasi. Teks tanpa penanda dipakai untuk kedua platform.
// Utas Threads: setiap bagian diberi penanda "— UTAS n/N —" supaya bisa dibaca ulang dari teks pesan.
const UTAS_RE = /— UTAS (\d+)\/(\d+) —\n/g;
const formatUtas = utas => utas.map((t, i) => `— UTAS ${i + 1}/${utas.length} —\n${t}`).join('\n\n');
function bacaUtas(text) {
  const t = String(text || '');
  const pos = [...t.matchAll(UTAS_RE)].map(m => ({ awal: m.index, isi: m.index + m[0].length }));
  return pos.map((p, i) => t.slice(p.isi, i + 1 < pos.length ? pos[i + 1].awal : undefined).trim()).filter(Boolean);
}

// Teks dari /utas: bagian dipisah baris kosong. Kalau belum bernomor, diberi nomor "1/N" otomatis.
function pecahUtas(args) {
  const bagian = String(args || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
  if (bagian.some(b => /^\d+\s*\/\s*\d+/.test(b))) return bagian;
  return bagian.map((b, i) => `${i + 1}/${bagian.length} ${b}`);
}

// Foto dibawa sebagai baris "🖼 Foto: https://..." di kepala pesan (sebelum penanda isi).
const FOTO_RE = /🖼 Foto: (https:\/\/\S+)/;
const bacaFoto = text => { const m = FOTO_RE.exec(String(text || '')); return m ? m[1] : ''; };
const barisFoto = draf => (draf && draf.foto ? [`🖼 Foto: ${draf.foto}`] : []);

// Isi draf (utas, atau Facebook + Threads) untuk ditulis ulang di pesan berikutnya.
function isiDraf(draf) {
  if (draf.utas && draf.utas.length) return formatUtas(draf.utas);
  const b = [];
  if (draf.facebook) b.push(PENANDA.facebook, draf.facebook);
  if (draf.threads) b.push(...(b.length ? [''] : []), PENANDA.threads, draf.threads);
  return b.join('\n');
}

function bacaDraf(text) {
  const d = bacaDrafTanpaFoto(text);
  const foto = bacaFoto(text);
  if (foto) d.foto = foto;
  return d;
}

function bacaDrafTanpaFoto(text) {
  const t = String(text || '');
  const utas = bacaUtas(t);
  if (utas.length) return { facebook: '', threads: utas[0], utas };
  const iFb = t.indexOf(PENANDA.facebook);
  const iTh = t.indexOf(PENANDA.threads);
  if (iFb < 0 && iTh < 0) {
    const isi = t.trim();
    return { facebook: isi, threads: isi };
  }
  const potong = (mulai, akhir) => (mulai < 0 ? '' : t.slice(mulai, akhir > mulai ? akhir : undefined).trim());
  return {
    facebook: potong(iFb < 0 ? -1 : iFb + PENANDA.facebook.length, iTh > iFb ? iTh : -1),
    threads: potong(iTh < 0 ? -1 : iTh + PENANDA.threads.length, iFb > iTh ? iFb : -1)
  };
}

// Satu pesan draf per postingan dari laporan Tim Relawan Digital.
function pesanDraf(post, id, saranTanggal) {
  const facebook = [post.caption_facebook, (post.hashtag || []).join(' ')].filter(Boolean).join('\n\n');
  const kepala = `DRAF Hari ${post.hari} (#${id}) · saran: /jadwal ${saranTanggal} ${post.jam_wib || '19:00'}`;
  return [kepala, '', PENANDA.facebook, facebook, '', PENANDA.threads, post.caption_threads].join('\n').slice(0, BATAS_PESAN);
}

// Pesan konfirmasi: kepala berisi jadwal, lalu caption yang akan dikirim. Dibaca ulang saat tombol ditekan.
function pesanKonfirmasi({ tanggal, jam, platforms }, draf, drafId, akun) {
  const baris = [
    'KONFIRMASI JADWAL',
    `Waktu: ${tanggal} ${jam} WIB`,
    `Platform: ${platforms.map(p => NAMA[p]).join(', ')}`,
    ...(akun ? [`Akun: ${akun.nama} [${akun.id}]`] : []),
    ...(drafId ? [`Draf: #${drafId}`] : []),
    ...barisFoto(draf),
    'Pastikan semua fakta, angka, dan kutipan sudah dicek sebelum menekan tombol.'
  ];
  if (draf.utas && draf.utas.length) baris.push('', formatUtas(draf.utas));
  else platforms.forEach(p => baris.push('', PENANDA[p], draf[p]));
  return baris.join('\n');
}

function pesanMintaFoto(draf, drafId) {
  return [`KIRIM FOTO · draf #${drafId}`, 'Balas pesan ini dengan FOTO (bukan file). Foto akan dilampirkan ke postingan di bawah. Pakai foto milik sendiri/relawan, bukan foto AI tokoh nyata.', '', isiDraf(draf)].join('\n');
}
function pesanDrafFoto(draf) {
  return [`DRAF + FOTO · tekan "📅 Jadwalkan"${draf.utas && draf.utas.length ? ' (utas, hanya Threads)' : ''}`, `🖼 Foto: ${draf.foto}`, '', isiDraf(draf)].join('\n');
}

function pesanDrafUtas(utas, kepala) {
  return [kepala || `DRAF UTAS · ${utas.length} bagian · tekan "📅 Jadwalkan" (hanya Threads)`, '', formatUtas(utas)].join('\n');
}

// Pesan yang muncul setelah tombol "Jadwalkan" ditekan. Koordinator cukup membalas dengan waktu.
function pesanPilihJadwal(draf, drafId) {
  if (draf.utas && draf.utas.length) {
    return [
      'PILIH JADWAL' + (drafId ? ` · draf #${drafId}` : ''),
      `Utas ${draf.utas.length} bagian, akan dijadwalkan ke Threads. Ketik waktu tayang sebagai balasan pesan ini, contoh:`,
      ...barisFoto(draf),
      '• besok 19:00', '• hari ini 20:30', '• 2026-12-05 08:00',
      '', formatUtas(draf.utas)
    ].join('\n');
  }
  return [
    'PILIH JADWAL' + (drafId ? ` · draf #${drafId}` : ''),
    'Ketik waktu tayang sebagai balasan pesan ini, contoh:',
    '• besok 19:00',
    '• hari ini 20:30',
    '• 2026-12-05 08:00',
    '• besok 19:00 fb   (hanya Facebook)',
    '• besok 19:00 threads   (hanya Threads)',
    ...barisFoto(draf),
    '',
    isiDraf(draf)
  ].join('\n');
}

function bacaKonfirmasi(text) {
  const t = String(text || '');
  const w = /Waktu: (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) WIB/.exec(t);
  const p = /Platform: ([^\n]+)/.exec(t);
  if (!t.startsWith('KONFIRMASI JADWAL') || !w || !p) return null;
  const platforms = ['facebook', 'threads'].filter(x => p[1].includes(NAMA[x]));
  const a = /\nAkun: (.*) \[([0-9A-Za-z_-]+)\]\n/.exec(t);
  const akun = a ? { nama: a[1], id: a[2], platform: platforms[0] } : null;
  return { tanggal: w[1], jam: w[2], platforms, draf: bacaDraf(t), drafId: bacaDrafId(t), akun };
}

// ID pesan draf asal (dibawa di teks PILIH JADWAL dan KONFIRMASI) untuk mengunci tombol 📅 setelah terjadwal.
function bacaDrafId(text) {
  const m = /(?:· draf #|Draf: #)(\d+)/.exec(String(text || '').split('\n').slice(0, 5).join('\n'));
  return m ? Number(m[1]) : 0;
}

// Waktu jadwal dari Zernio: ISO dengan zona dipakai apa adanya; tanpa zona dianggap WIB (cara bot menjadwalkan).
function waktuPost(p) {
  const s = String((p && p.scheduledFor) || '');
  if (!s) return NaN;
  return Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : s.slice(0, 19) + '+07:00');
}

const formatAntrean = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
});

// Ringkas antrean Zernio: hanya jadwal yang belum tayang, urut paling dekat, tandai isi yang dobel per platform.
function ringkasAntrean(data, now = Date.now(), maks = 15) {
  const list = Array.isArray(data) ? data : (data && (data.posts || data.data || data.items)) || [];
  const baris = [];
  list.forEach(p => {
    const waktu = waktuPost(p);
    const status = String((p && p.status) || '').toLowerCase();
    if (isNaN(waktu) || waktu < now || ['published', 'failed', 'cancelled', 'canceled', 'deleted'].includes(status)) return;
    const platforms = (Array.isArray(p.platforms) ? p.platforms : []).map(x => String((x && x.platform) || x || '').toLowerCase()).filter(Boolean);
    const isi = String(p.content || '').replace(/\s+/g, ' ').trim();
    (platforms.length ? platforms : ['?']).forEach(pl => baris.push({ waktu, platform: pl, isi, id: String(p._id || p.id || '') }));
  });
  baris.sort((a, b) => a.waktu - b.waktu);
  const hitung = {};
  baris.forEach(b => { const k = b.platform + '|' + b.isi; hitung[k] = (hitung[k] || 0) + 1; });
  const dobel = baris.filter(b => hitung[b.platform + '|' + b.isi] > 1).length;
  if (!baris.length) return { teks: '📭 Antrean kosong: tidak ada postingan terjadwal yang belum tayang.', jumlah: 0, dobel: 0 };
  const teks = ['🗓 ANTREAN TERJADWAL (' + baris.length + ')', ''];
  baris.slice(0, maks).forEach(b => {
    const nama = NAMA[b.platform] || b.platform;
    const tanda = hitung[b.platform + '|' + b.isi] > 1 ? '⚠️ DOBEL · ' : '';
    teks.push(`• ${formatAntrean.format(new Date(b.waktu))} WIB · ${nama}`, `  ${tanda}${b.isi.slice(0, 80)}${b.isi.length > 80 ? '…' : ''}`);
  });
  if (baris.length > maks) teks.push('', `…dan ${baris.length - maks} lainnya. Lihat semua di dashboard Zernio.`);
  if (dobel) teks.push('', `⚠️ Ada ${dobel} postingan dengan isi sama di platform yang sama. Hapus yang tidak perlu di dashboard Zernio (Posts → All posts).`);
  return { teks: teks.join('\n'), jumlah: baris.length, dobel };
}

// PILIH AKUN: jadwal + draf; pilihan akun disimpan di tombol (✅/⬜ dan callback "t:<id>"), tanpa database.
function pesanPilihAkun({ tanggal, jam, platforms }, draf, drafId) {
  const baris = [
    'PILIH AKUN',
    `Waktu: ${tanggal} ${jam} WIB`,
    `Platform: ${platforms.map(p => NAMA[p]).join(', ')}`,
    ...(drafId ? [`Draf: #${drafId}`] : []),
    ...barisFoto(draf),
    'Centang akun tujuan lalu tekan "Lanjut". Akun tambahan mendapat versi tulisan yang disesuaikan dengan halamannya, dan setiap versi dikonfirmasi satu per satu.'
  ];
  platforms.forEach(p => baris.push('', PENANDA[p], draf[p]));
  return baris.join('\n');
}

function keyboardAkun(daftar) {
  const rows = daftar.map(a => [{ text: `${a.on ? '✅' : '⬜'} ${NAMA[a.platform] || a.platform} · ${a.nama}`.slice(0, 60), callback_data: 't:' + a.id }]);
  rows.push([{ text: 'Lanjut ➜', callback_data: 'lanjut' }, { text: '✖ Batal', callback_data: 'batal' }]);
  return { inline_keyboard: rows };
}

// Baca kembali pilihan dari tombol pesan PILIH AKUN.
function bacaKeyboardAkun(markup) {
  const rows = (markup && markup.inline_keyboard) || [];
  return rows.flat().filter(b => String(b.callback_data || '').startsWith('t:')).map(b => {
    const m = /^(✅|⬜) (Facebook|Threads) · (.*)$/.exec(b.text) || [];
    return { id: b.callback_data.slice(2), on: m[1] === '✅', platform: m[2] === 'Threads' ? 'threads' : 'facebook', nama: m[3] || '' };
  });
}

// Daftar chat yang boleh memerintah bot (env TELEGRAM_ALLOWED_CHAT_IDS, dipisah koma).
function chatDiizinkan(chatId, daftar) {
  const ids = String(daftar || '').split(/[\s,]+/).filter(Boolean);
  return ids.length > 0 && ids.includes(String(chatId));
}

const BANTUAN = [
  'Bot Koordinator — Gibran For 2029 (halaman pendukung, bukan akun resmi)',
  '',
  '1) /draf <perintah>',
  '   Tim Relawan Digital menyusun draf. Contoh: /draf utas edukasi tentang satu program',
  '',
  '2) /tulis <teks>',
  '   Pakai teks Anda sendiri sebagai draf (sama untuk Facebook dan Threads).',
  '',
  '3) Tekan tombol "📅 Jadwalkan" di bawah draf, lalu ketik waktunya:',
  '   besok 19:00   ·   hari ini 20:30   ·   2026-12-05 08:00',
  '   tambahkan "fb" atau "threads" untuk satu platform saja.',
  '   (Cara lama tetap bisa: reply draf dengan /jadwal besok 19:00)',
  '',
  '4) Bot mengirim konfirmasi. Tekan "Sudah cek fakta — Jadwalkan" untuk mengirim ke Zernio.',
  '   Setelah terjadwal, tombol 📅 di draf itu terkunci supaya tidak terjadwal dua kali.',
  '',
  '5) /utas <teks> — utas Threads bersambung. Pisahkan tiap bagian dengan baris kosong',
  '   (2-10 bagian, maks. 500 karakter per bagian), lalu tekan "📅 Jadwalkan".',
  '',
  '   🖼 Foto: tekan "Tambah foto" di bawah draf lalu balas dengan foto,',
  '   atau kirim foto dengan caption /tulis <teks> atau /utas <teks>. Pakai foto milik sendiri/relawan.',
  '',
  '6) /antrean — lihat semua postingan yang terjadwal (ada tanda ⚠️ kalau ada yang dobel).',
  '',
  '7) /video <ide> — rencana video pendek + prompt Google Flow per adegan (dibuat manual di Flow).',
  '   Visual tanpa wajah orang nyata; beri label "Dibuat dengan AI" saat mengunggah.',
  '',
  'Tidak ada yang terposting tanpa tombol konfirmasi. Untuk mengedit draf: salin, ubah, lalu kirim ulang dengan /tulis.'
].join('\n');

module.exports = { bacaFoto, isiDraf, pesanMintaFoto, pesanDrafFoto, pecahUtas, bacaUtas, formatUtas, pesanDrafUtas, NAMA, pesanPilihAkun, keyboardAkun, bacaKeyboardAkun, PENANDA, BANTUAN, pesanPilihJadwal, bacaDrafId, ringkasAntrean, waktuPost, bacaPerintah, bacaJadwal, bacaDraf, pesanDraf, pesanKonfirmasi, bacaKonfirmasi, chatDiizinkan, tanggalWib };
