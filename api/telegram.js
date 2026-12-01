'use strict';
// Webhook bot Telegram untuk Koordinator: /draf, /tulis, /jadwal (balas draf), lalu tombol konfirmasi cek fakta.
const { safeEqual, configProblem } = require('./_lib');
const { env, fetchJson, gemini, zernio, idLaporan, akunZernio, daftarAkun, unggahZernio } = require('../lib/util');
const { buatPermintaan, teksGemini, rapikanLaporan, buatPermintaanVersi, bacaVersi, buatPermintaanVideo, rapikanVideo } = require('../lib/marketing');
const { siapkanPost, hasilZernio, ringkasJadwal } = require('../lib/jadwal');
const tg = require('../lib/telegram');

const api = (method, body) => fetchJson(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/${method}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}, 15000);
const TOMBOL_JADWAL = { reply_markup: { inline_keyboard: [[{ text: '📅 Jadwalkan', callback_data: 'jadwal' }, { text: '🖼 Tambah foto', callback_data: 'foto' }]] } };

// Status tombol di pesan DRAF: siap -> menunggu (📅 ditekan) -> terjadwal (terkunci).
const MARKUP_DRAF = {
  siap: TOMBOL_JADWAL.reply_markup,
  menunggu: { inline_keyboard: [[{ text: '⏳ Menunggu jadwal · tekan untuk buka lagi', callback_data: 'buka' }]] },
  terjadwal: label => ({ inline_keyboard: [[{ text: `🔒 Terjadwal ${label}`, callback_data: 'info' }]] })
};
const ubahTombolDraf = (chat_id, message_id, reply_markup) =>
  message_id ? api('editMessageReplyMarkup', { chat_id, message_id, reply_markup }) : null;

// Catat kegagalan kirim (misal token salah) tanpa membocorkan token atau isi pesan.
async function kirim(chat_id, text, extra = {}) {
  const r = await api('sendMessage', { chat_id, text: String(text).slice(0, 4096), ...extra });
  if (!r.ok) console.error(`[telegram] sendMessage gagal ke chat ${chat_id}: ${r.pesan}`);
  return r;
}

async function perintahDraf(chatId, args) {
  if (!env('GEMINI_API_KEY')) return kirim(chatId, 'GEMINI_API_KEY belum diisi di Vercel.');
  await kirim(chatId, '⏳ Tim Relawan Digital sedang menyusun draf (maks. ±45 detik)...');
  const id = idLaporan();
  const r = await gemini(env('GEMINI_MODEL'), buatPermintaan(args));
  const { balasan } = rapikanLaporan({ raw: r.ok ? teksGemini(r.data) : '', galat: r.ok ? '' : r.pesan, perintah: args || undefined, id });
  if (!r.ok) console.error(`[telegram #${id}] Gemini ${r.pesan}`);
  if (balasan.status === 'gagal' || !balasan.sosmed.posts.length) return kirim(chatId, `❌ Draf gagal dibuat (#${id}). ${balasan.masalah}`);

  const a = balasan.analyst;
  const ringkas = [`Laporan #${id}`, a.ringkasan];
  if (a.perlu_dicek.length) ringkas.push('', '⚠️ WAJIB DICEK SEBELUM POSTING:', ...a.perlu_dicek.map(t => '• ' + t));
  ringkas.push('', 'Tekan "📅 Jadwalkan" di bawah draf yang dipilih, lalu ketik waktunya (contoh: besok 19:00).');
  await kirim(chatId, ringkas.filter(x => x !== undefined).join('\n'));
  for (const [i, post] of balasan.sosmed.posts.entries()) {
    await kirim(chatId, tg.pesanDraf(post, id, tg.tanggalWib(i + 1)), TOMBOL_JADWAL);
    const utas = (post.utas_threads || []).filter(Boolean);
    if (utas.length >= 2 && !cekUtas(utas)) {
      await kirim(chatId, tg.pesanDrafUtas(utas, `DRAF UTAS Hari ${post.hari} (#${id}) · ${utas.length} bagian · tekan "📅 Jadwalkan" (hanya Threads)`), TOMBOL_JADWAL);
    }
  }
}

// Aturan utas Threads: 2-10 bagian, tiap bagian maks. 500 karakter.
function cekUtas(utas) {
  if (utas.length < 2) return 'Utas minimal 2 bagian. Pisahkan tiap bagian dengan baris kosong.';
  if (utas.length > 10) return `Utas maksimal 10 bagian (sekarang ${utas.length}).`;
  const panjang = utas.map((t, i) => [i + 1, t.length]).filter(([, n]) => n > 500);
  if (panjang.length) return 'Bagian ini melebihi 500 karakter: ' + panjang.map(([i, n]) => `${i} (${n})`).join(', ') + '. Pendekkan lalu kirim ulang.';
  return '';
}

// Draf manual dari teks sendiri. Teks > 500 karakter: hanya Facebook (Threads dilewati, sarankan /utas).
function buatDrafManual(chatId, teks) {
  const isi = String(teks || '').trim();
  if (isi.length > 500) {
    return kirim(chatId, 'DRAF MANUAL · hanya Facebook (teks > 500 karakter, terlalu panjang untuk Threads; pakai /utas untuk Threads)\n\n'
      + tg.PENANDA.facebook + '\n' + isi, TOMBOL_JADWAL);
  }
  return kirim(chatId, 'DRAF MANUAL · tekan "📅 Jadwalkan" untuk menjadwalkan\n\n' + tg.PENANDA.facebook + '\n' + isi + '\n\n' + tg.PENANDA.threads + '\n' + isi, TOMBOL_JADWAL);
}

// /tulis atau /utas tanpa teks: minta teks lewat balasan (force_reply) supaya pesan berikutnya tidak "tersesat".
const MINTA_TEKS = {
  tulis: 'TULIS DRAF\nKirim teks postingan sebagai balasan pesan ini (boleh beberapa paragraf).',
  utas: 'TULIS UTAS\nKirim isi utas sebagai balasan pesan ini. Pisahkan tiap bagian dengan baris kosong (2-10 bagian, maks. 500 karakter per bagian).'
};
const mintaTeks = (chatId, jenis) => kirim(chatId, MINTA_TEKS[jenis], { reply_markup: { force_reply: true, input_field_placeholder: 'Tulis di sini...' } });

async function perintahUtas(chatId, args) {
  if (!args) return mintaTeks(chatId, 'utas');
  const utas = tg.pecahUtas(args);
  const galat = cekUtas(utas);
  if (galat) return kirim(chatId, galat);
  const teks = tg.pesanDrafUtas(utas);
  if (teks.length > 4096) return kirim(chatId, 'Utas terlalu panjang untuk satu pesan Telegram (maks. ±4000 karakter total). Pendekkan beberapa bagian.');
  return kirim(chatId, teks, TOMBOL_JADWAL);
}

// Foto dari Telegram -> unduh -> unggah ke Zernio -> URL publik untuk dilampirkan ke postingan.
async function unggahFotoTelegram(foto) {
  const f = await api('getFile', { file_id: foto.file_id });
  const path = f.ok && f.data && f.data.result && f.data.result.file_path;
  if (!path) return { ok: false, pesan: 'Foto tidak bisa diambil dari Telegram.' };
  if ((f.data.result.file_size || 0) > 8 * 1024 * 1024) return { ok: false, pesan: 'Foto terlalu besar (maks. 8 MB).' };
  let res;
  try { res = await fetch(`https://api.telegram.org/file/bot${env('TELEGRAM_BOT_TOKEN')}/${path}`, { signal: AbortSignal.timeout(20000) }); }
  catch { return { ok: false, pesan: 'Unduh foto dari Telegram gagal.' }; }
  if (!res.ok) return { ok: false, pesan: `Unduh foto dari Telegram gagal (HTTP ${res.status}).` };
  const buf = Buffer.from(await res.arrayBuffer());
  return unggahZernio(buf, 'image/jpeg', `relawan-tg-${idLaporan().toLowerCase()}.jpg`);
}

// Foto dikirim: sebagai balasan "KIRIM FOTO", atau dengan caption /tulis atau /utas.
async function terimaFoto(chatId, msg) {
  if (!env('ZERNIO_API_KEY')) return kirim(chatId, 'ZERNIO_API_KEY belum diisi di Vercel.');
  const balasKe = String((msg.reply_to_message && msg.reply_to_message.text) || '');
  const cap = tg.bacaPerintah(msg.caption || '');
  let draf;
  if (balasKe.startsWith('KIRIM FOTO')) draf = tg.bacaDraf(balasKe);
  else if (cap && cap.cmd === 'utas' && cap.args) {
    const utas = tg.pecahUtas(cap.args);
    const galat = cekUtas(utas);
    if (galat) return kirim(chatId, galat);
    draf = { facebook: '', threads: utas[0], utas };
  } else if (cap && cap.cmd === 'tulis' && cap.args) {
    const isi = cap.args.trim();
    draf = isi.length > 500 ? { facebook: isi, threads: '' } : { facebook: isi, threads: isi };
  } else {
    return kirim(chatId, 'Untuk melampirkan foto: tekan "🖼 Tambah foto" di bawah pesan DRAF lalu balas dengan foto, atau kirim foto dengan caption /tulis <teks> atau /utas <teks>.');
  }
  await kirim(chatId, '⏳ Mengunggah foto...');
  const r = await unggahFotoTelegram(msg.photo[msg.photo.length - 1]);
  if (!r.ok) { console.error('[telegram] foto: ' + r.pesan); return kirim(chatId, '❌ ' + r.pesan); }
  draf.foto = r.url;
  const teks = tg.pesanDrafFoto(draf);
  if (teks.length > 4096) return kirim(chatId, 'Draf terlalu panjang untuk satu pesan Telegram. Pendekkan teksnya.');
  return kirim(chatId, teks, TOMBOL_JADWAL);
}

async function perintahJadwal(chatId, args, reply) {
  if (!reply || !reply.text) return kirim(chatId, 'Bot belum tahu draf mana yang dijadwalkan.\nTekan tombol "📅 Jadwalkan" di bawah pesan DRAF, lalu ketik waktunya (contoh: besok 19:00).');
  const j = tg.bacaJadwal(args);
  if (j.galat) return kirim(chatId, `${j.galat}\nContoh: besok 19:00 · hari ini 20:30 · 2026-12-05 08:00 · besok 19:00 fb`);
  const draf = tg.bacaDraf(reply.text);
  if (draf.utas && draf.utas.length) {
    // Utas hanya untuk Threads, ke akun Threads pertama (pilih akun belum berlaku untuk utas).
    const galat = cekUtas(draf.utas);
    if (galat) return kirim(chatId, galat);
    const idUtas = tg.bacaDrafId(reply.text) || (/^DRAF/.test(reply.text) ? reply.message_id : 0);
    const teksUtas = tg.pesanKonfirmasi({ ...j, platforms: ['threads'] }, draf, idUtas);
    if (teksUtas.length > 4096) return kirim(chatId, 'Utas terlalu panjang untuk satu pesan Telegram. Pendekkan beberapa bagian.');
    return kirim(chatId, teksUtas, { reply_markup: KONFIRMASI_MARKUP });
  }
  const terisi = j.platforms.filter(p => draf[p]);
  if (terisi.length && terisi.length < j.platforms.length) j.platforms = terisi; // misal draf hanya Facebook
  const kosong = j.platforms.filter(p => !draf[p]);
  if (kosong.length) return kirim(chatId, `Caption ${kosong.join(' dan ')} kosong di pesan yang dibalas.`);
  if (j.platforms.includes('threads') && draf.threads.length > 500) return kirim(chatId, 'Teks Threads melebihi 500 karakter. Pendekkan lalu kirim ulang dengan /tulis, atau jadwalkan "fb" saja.');
  // Draf asal: dari PILIH JADWAL, atau pesan DRAF yang langsung dibalas dengan /jadwal (cara lama).
  const drafId = tg.bacaDrafId(reply.text) || (/^DRAF/.test(reply.text) ? reply.message_id : 0);
  // Lebih dari satu akun di platform yang dipilih: tampilkan pilihan akun dulu.
  if (env('ZERNIO_API_KEY')) {
    const { akun } = await daftarAkun(j.platforms);
    const perPlatform = j.platforms.map(p => akun.filter(a => a.platform === p).length);
    if (perPlatform.some(n => n > 1)) {
      const pilihan = akun.slice(0, 12).map(a => ({ ...a, on: akun.find(x => x.platform === a.platform) === a }));
      const teksPilih = tg.pesanPilihAkun(j, draf, drafId);
      if (teksPilih.length > 4096) return kirim(chatId, 'Draf terlalu panjang untuk satu pesan Telegram. Pendekkan caption.');
      return kirim(chatId, teksPilih, { reply_markup: tg.keyboardAkun(pilihan) });
    }
  }
  const teks = tg.pesanKonfirmasi(j, draf, drafId);
  if (teks.length > 4096) return kirim(chatId, 'Draf terlalu panjang untuk satu pesan Telegram. Pendekkan caption.');
  return kirim(chatId, teks, {
    reply_markup: { inline_keyboard: [[
      { text: '✅ Sudah cek fakta — Jadwalkan', callback_data: 'ok' },
      { text: '✖ Batal', callback_data: 'batal' }
    ]] }
  });
}

// /video: rencana video untuk dibuat manual di Google Flow. Setiap prompt dikirim sebagai pesan terpisah supaya mudah disalin.
async function perintahVideo(chatId, ide) {
  if (!env('GEMINI_API_KEY')) return kirim(chatId, 'GEMINI_API_KEY belum diisi di Vercel.');
  await kirim(chatId, '🎬 Menyusun rencana video dan prompt Google Flow (±30 detik)...');
  const r = await gemini(env('GEMINI_MODEL'), buatPermintaanVideo(ide));
  if (!r.ok) console.error(`[telegram] /video Gemini ${r.pesan}`);
  const v = r.ok ? rapikanVideo(teksGemini(r.data)) : null;
  if (!v) return kirim(chatId, '❌ Rencana video gagal dibuat. Coba lagi dengan ide yang lebih spesifik, misal: /video suasana taman kota sore hari');

  const kepala = [`🎬 ${v.judul || 'Rencana video'}${v.durasi ? ` (±${v.durasi} detik)` : ''}`, ''];
  v.adegan.forEach(a => kepala.push(`Adegan ${a.no}${a.detik ? ` (${a.detik} dtk)` : ''}`, `  Teks layar: ${a.teks_layar || '-'}`, `  Voiceover: ${a.voiceover || '-'}`));
  if (v.perlu_dicek.length) kepala.push('', '⚠️ WAJIB DICEK:', ...v.perlu_dicek.map(t => '• ' + t));
  kepala.push('', 'Cara pakai: salin setiap PROMPT FLOW di bawah ke Google Flow (1 prompt = 1 klip), gabungkan klipnya, tambahkan teks layar dan voiceover, lalu unggah lewat Business Suite atau TikTok Studio.',
    '', '⚠️ Wajib beri label "Dibuat dengan AI" saat mengunggah. Jangan ubah prompt untuk menampilkan Gibran atau orang nyata.');
  await kirim(chatId, kepala.join('\n'));
  for (const a of v.adegan) await kirim(chatId, `PROMPT FLOW · Adegan ${a.no}\n\n${a.prompt}`);
  return kirim(chatId, ['CAPTION (salin untuk unggahan)', '', v.caption, '', v.hashtag.join(' '), '', '#DibuatDenganAI'].join('\n'));
}

async function perintahAntrean(chatId) {
  if (!env('ZERNIO_API_KEY')) return kirim(chatId, 'ZERNIO_API_KEY belum diisi di Vercel.');
  // Urut jadwal terbaru dulu supaya postingan yang akan datang ada di halaman pertama.
  let r = await zernio('/v1/posts?sortBy=scheduled-desc', { method: 'GET' });
  if (r.status === 400) r = await zernio('/v1/posts', { method: 'GET' });
  if (!r.ok) {
    console.error(`[telegram] antrean Zernio gagal: ${r.pesan}`);
    return kirim(chatId, `❌ Antrean Zernio tidak bisa diambil (${r.pesan.slice(0, 120)}). Cek langsung di dashboard Zernio → Posts.`);
  }
  const { teks, jumlah, dobel } = tg.ringkasAntrean(r.data);
  console.log(`[telegram] antrean: ${jumlah} terjadwal, ${dobel} dobel`);
  return kirim(chatId, teks);
}

const KONFIRMASI_MARKUP = { inline_keyboard: [[
  { text: '✅ Sudah cek fakta — Jadwalkan', callback_data: 'ok' },
  { text: '✖ Batal', callback_data: 'batal' }
]] };

// "Lanjut" di PILIH AKUN: akun pertama tiap platform memakai draf asli, akun lain mendapat versi yang disesuaikan.
// Setiap akun mendapat pesan KONFIRMASI sendiri, jadi setiap versi dibaca dan dicek manusia sebelum terjadwal.
async function lanjutAkun(q) {
  const chatId = q.message.chat.id;
  const teks = q.message.text || '';
  const pilih = tg.bacaKeyboardAkun(q.message.reply_markup).filter(a => a.on);
  if (!pilih.length) return api('answerCallbackQuery', { callback_query_id: q.id, text: 'Centang minimal satu akun.', show_alert: true });
  const w = /Waktu: (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) WIB/.exec(teks);
  if (!w) return api('answerCallbackQuery', { callback_query_id: q.id, text: 'Pesan tidak terbaca. Ulangi dari 📅.' });
  const draf = tg.bacaDraf(teks);
  const drafId = tg.bacaDrafId(teks);
  await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Menyiapkan konfirmasi per akun...' });
  await api('editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });

  const pertama = {};
  const target = [];
  pilih.forEach((a, i) => {
    if (!pertama[a.platform]) pertama[a.platform] = a.id;
    else target.push({ key: 'a' + i, platform: a.platform, nama: a.nama, id: a.id });
  });
  let versi = {};
  if (target.length) {
    await kirim(chatId, `✍️ Menyesuaikan tulisan untuk ${target.length} akun tambahan (±30 detik)...`);
    const r = await gemini(env('GEMINI_MODEL'), buatPermintaanVersi(draf, target));
    if (!r.ok) console.error(`[telegram] versi per akun gagal: ${r.pesan}`);
    versi = r.ok ? bacaVersi(teksGemini(r.data), target) : {};
  }
  let terkirim = 0;
  for (const a of pilih) {
    const t = target.find(x => x.id === a.id);
    const isi = t ? versi[t.key] : draf[a.platform];
    if (!isi) { await kirim(chatId, `⚠️ Versi untuk ${tg.NAMA[a.platform]} · ${a.nama} gagal dibuat. Coba lagi dari 📅, atau jadwalkan akun itu dengan /tulis.`); continue; }
    const d = { facebook: a.platform === 'facebook' ? isi : '', threads: a.platform === 'threads' ? isi : '', ...(draf.foto ? { foto: draf.foto } : {}) };
    const pesan = tg.pesanKonfirmasi({ tanggal: w[1], jam: w[2], platforms: [a.platform] }, d, drafId, a);
    await kirim(chatId, pesan.slice(0, 4096), { reply_markup: KONFIRMASI_MARKUP });
    terkirim++;
  }
  if (terkirim) await kirim(chatId, `Cek setiap versi di atas, lalu tekan ✅ satu per satu untuk akun yang mau dijadwalkan.`);
}

async function tombol(q) {
  const chatId = q.message.chat.id;
  const msgId = q.message.message_id;
  const ubah = text => api('editMessageText', { chat_id: chatId, message_id: msgId, text: String(text).slice(0, 4096) });
  if (String(q.data).startsWith('t:')) {
    const daftar = tg.bacaKeyboardAkun(q.message.reply_markup).map(a => (a.id === q.data.slice(2) ? { ...a, on: !a.on } : a));
    await api('answerCallbackQuery', { callback_query_id: q.id });
    return api('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: tg.keyboardAkun(daftar) });
  }
  if (q.data === 'lanjut') return lanjutAkun(q);
  if (q.data === 'jadwal') {
    await api('answerCallbackQuery', { callback_query_id: q.id });
    const draf = tg.bacaDraf(q.message.text);
    // Kunci sementara supaya satu draf tidak membuka beberapa proses jadwal sekaligus.
    await ubahTombolDraf(chatId, msgId, MARKUP_DRAF.menunggu);
    // force_reply membuka mode balas otomatis, jadi Koordinator cukup mengetik waktunya.
    return kirim(chatId, tg.pesanPilihJadwal(draf, msgId), { reply_markup: { force_reply: true, input_field_placeholder: 'besok 19:00' } });
  }
  if (q.data === 'foto') {
    await api('answerCallbackQuery', { callback_query_id: q.id });
    const draf = tg.bacaDraf(q.message.text);
    return kirim(chatId, tg.pesanMintaFoto(draf, msgId).slice(0, 4096), { reply_markup: { force_reply: true, input_field_placeholder: 'Lampirkan foto...' } });
  }
  if (q.data === 'buka') {
    await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Tombol Jadwalkan dibuka lagi.' });
    return ubahTombolDraf(chatId, msgId, MARKUP_DRAF.siap);
  }
  if (q.data === 'info') {
    return api('answerCallbackQuery', { callback_query_id: q.id, text: 'Draf ini sudah terjadwal. Cek /antrean. Untuk mengubah, edit atau hapus di dashboard Zernio.', show_alert: true });
  }
  if (q.data === 'batal') {
    await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Dibatalkan' });
    // Konfirmasi per akun: hanya batalkan akun ini, draf tetap seperti adanya.
    if (/\nAkun: /.test(q.message.text || '')) return ubah('✖ Jadwal untuk akun ini dibatalkan.');
    await ubahTombolDraf(chatId, tg.bacaDrafId(q.message.text), MARKUP_DRAF.siap);
    return ubah('✖ Jadwal dibatalkan. Tombol 📅 di draf sudah aktif lagi.');
  }
  if (q.data !== 'ok') return api('answerCallbackQuery', { callback_query_id: q.id });

  const k = tg.bacaKonfirmasi(q.message.text);
  if (!k || !k.platforms.length) { await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Pesan konfirmasi tidak terbaca.' }); return; }
  if (!env('ZERNIO_API_KEY')) { await api('answerCallbackQuery', { callback_query_id: q.id, text: 'ZERNIO_API_KEY belum diisi.' }); return; }
  await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Menjadwalkan...' });
  // Hapus tombol dulu supaya tidak ditekan dua kali. Kunci idempotensi juga mencegah duplikat di Zernio.
  await api('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: { inline_keyboard: [] } });

  const id = idLaporan();
  const post = {
    hari: 1, tanggal: k.tanggal, jam: k.jam, platforms: k.platforms,
    captionFacebook: k.draf.facebook.slice(0, 5000), captionThreads: k.draf.threads.slice(0, 500),
    utas: k.draf.utas && k.draf.utas.length ? k.draf.utas.map(t => t.slice(0, 500)) : [], mediaUrl: k.draf.foto || ''
  };
  // Konfirmasi per akun membawa ID akunnya sendiri; konfirmasi biasa memakai akun pertama per platform.
  const { akun, pesan } = k.akun ? { akun: { [k.akun.platform]: k.akun.id }, pesan: '' } : await akunZernio(k.platforms);
  if (pesan) console.error(`[telegram #${id}] ${pesan}`);
  const { siap, ditolak } = siapkanPost([post], akun);
  const hasil = [];
  for (const item of siap) {
    const r = await zernio('/v1/posts', { body: item.body, headers: { 'Idempotency-Key': item.idempotencyKey } });
    if (!r.ok && r.status !== 409) console.error(`[telegram #${id}] ${item.platform}: ${r.pesan}`);
    hasil.push(hasilZernio(item, r));
  }
  const { waText } = ringkasJadwal({ hasil, ditolak, id });
  // Kunci draf asal kalau ada yang berhasil; kalau semua gagal, buka lagi supaya bisa dicoba ulang.
  const berhasil = hasil.some(h => h.ok);
  await ubahTombolDraf(chatId, k.drafId, berhasil ? MARKUP_DRAF.terjadwal(`${k.tanggal} ${k.jam}`) : MARKUP_DRAF.siap);
  const dari = q.from && (q.from.username ? '@' + q.from.username : q.from.first_name);
  return kirim(chatId, waText.replace(/\*/g, '') + (dari ? `\nDikonfirmasi oleh: ${dari}` : ''), { reply_to_message_id: msgId });
}

module.exports = async (req, res) => {
  const selesai = () => res.status(200).json({ ok: true });
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Metode tidak diizinkan.' }); }
  const config = configProblem(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET']);
  if (config) { console.error('[telegram] ' + config); return res.status(500).json({ error: config }); }
  // Telegram mengirim secret_token (dari setWebhook) di header ini. Tanpa itu, tolak.
  if (!safeEqual(req.headers['x-telegram-bot-api-secret-token'] || '', env('TELEGRAM_WEBHOOK_SECRET'))) {
    console.warn('[telegram] ditolak: secret webhook tidak cocok dengan TELEGRAM_WEBHOOK_SECRET');
    return res.status(401).json({ error: 'Tidak diizinkan.' });
  }

  const update = req.body || {};
  const q = update.callback_query;
  const msg = update.message;
  const chatId = q ? q.message && q.message.chat.id : msg && msg.chat.id;
  if (!chatId) return selesai();
  const jenis = q ? 'tombol ' + q.data : (tg.bacaPerintah(msg && msg.text) || {}).cmd || 'pesan biasa';
  const izin = tg.chatDiizinkan(chatId, env('TELEGRAM_ALLOWED_CHAT_IDS'));
  console.log(`[telegram] update dari chat ${chatId}: ${jenis} (${izin ? 'diizinkan' : 'BELUM diizinkan'})`);

  try {
    if (!izin) {
      // Hanya beri tahu ID chat supaya Koordinator bisa mendaftarkannya. Tidak ada aksi lain.
      if (msg && tg.bacaPerintah(msg.text)) await kirim(chatId, `Chat ini belum diizinkan.\nID chat: ${chatId}\nMinta Koordinator menambahkannya ke TELEGRAM_ALLOWED_CHAT_IDS di Vercel, lalu Redeploy.`);
      if (q) await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Chat ini belum diizinkan.' });
      return selesai();
    }
    if (q) { await tombol(q); return selesai(); }

    if (msg && Array.isArray(msg.photo) && msg.photo.length) { await terimaFoto(chatId, msg); return selesai(); }
    const p = tg.bacaPerintah(msg && msg.text);
    const balasPilih = msg && msg.reply_to_message && String(msg.reply_to_message.text || '').startsWith('PILIH JADWAL');
    if (!p && balasPilih) { await perintahJadwal(chatId, msg.text, msg.reply_to_message); return selesai(); }
    const balasKe = String((msg && msg.reply_to_message && msg.reply_to_message.text) || '');
    if (!p && msg && msg.text && balasKe.startsWith('TULIS DRAF')) { await buatDrafManual(chatId, msg.text.slice(0, 5000)); return selesai(); }
    if (!p && msg && msg.text && balasKe.startsWith('TULIS UTAS')) { await perintahUtas(chatId, msg.text.slice(0, 6000)); return selesai(); }
    if (!p) {
      if (msg && msg.text) await kirim(chatId, 'Ketik /bantuan untuk melihat cara memakai bot. Untuk menjadwalkan, tekan "📅 Jadwalkan" di bawah pesan DRAF.');
      return selesai();
    }
    if (p.cmd === 'start' || p.cmd === 'bantuan' || p.cmd === 'help') await kirim(chatId, tg.BANTUAN + `\n\nID chat ini: ${chatId}`);
    else if (p.cmd === 'antrean' || p.cmd === 'antrian') await perintahAntrean(chatId);
    else if (p.cmd === 'video') await perintahVideo(chatId, p.args.slice(0, 500));
    else if (p.cmd === 'draf') await perintahDraf(chatId, p.args.slice(0, 1500));
    else if (p.cmd === 'tulis') {
      if (!p.args) await mintaTeks(chatId, 'tulis');
      else await buatDrafManual(chatId, p.args.slice(0, 5000));
    } else if (p.cmd === 'utas') await perintahUtas(chatId, p.args.slice(0, 6000));
    else if (p.cmd === 'jadwal') await perintahJadwal(chatId, p.args, msg.reply_to_message);
    else await kirim(chatId, 'Perintah tidak dikenal. Ketik /bantuan.');
  } catch (err) {
    console.error('[telegram]', err);
    await kirim(chatId, '❌ Terjadi kesalahan di server. Coba lagi.').catch(() => {});
  }
  // Selalu 200 supaya Telegram tidak mengirim ulang update yang sama.
  return selesai();
};
