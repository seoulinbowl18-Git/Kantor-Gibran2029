'use strict';
// Webhook bot Telegram untuk Koordinator: /draf, /tulis, /jadwal (balas draf), lalu tombol konfirmasi cek fakta.
const { safeEqual, configProblem } = require('./_lib');
const { env, fetchJson, gemini, zernio, idLaporan, akunZernio } = require('../lib/util');
const { buatPermintaan, teksGemini, rapikanLaporan } = require('../lib/marketing');
const { siapkanPost, hasilZernio, ringkasJadwal } = require('../lib/jadwal');
const tg = require('../lib/telegram');

const api = (method, body) => fetchJson(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/${method}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}, 15000);
const TOMBOL_JADWAL = { reply_markup: { inline_keyboard: [[{ text: '📅 Jadwalkan', callback_data: 'jadwal' }]] } };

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
  }
}

async function perintahJadwal(chatId, args, reply) {
  if (!reply || !reply.text) return kirim(chatId, 'Bot belum tahu draf mana yang dijadwalkan.\nTekan tombol "📅 Jadwalkan" di bawah pesan DRAF, lalu ketik waktunya (contoh: besok 19:00).');
  const j = tg.bacaJadwal(args);
  if (j.galat) return kirim(chatId, `${j.galat}\nContoh: besok 19:00 · hari ini 20:30 · 2026-12-05 08:00 · besok 19:00 fb`);
  const draf = tg.bacaDraf(reply.text);
  const kosong = j.platforms.filter(p => !draf[p]);
  if (kosong.length) return kirim(chatId, `Caption ${kosong.join(' dan ')} kosong di pesan yang dibalas.`);
  if (j.platforms.includes('threads') && draf.threads.length > 500) return kirim(chatId, 'Teks Threads melebihi 500 karakter. Pendekkan lalu kirim ulang dengan /tulis, atau jadwalkan "fb" saja.');
  // Draf asal: dari PILIH JADWAL, atau pesan DRAF yang langsung dibalas dengan /jadwal (cara lama).
  const drafId = tg.bacaDrafId(reply.text) || (/^DRAF/.test(reply.text) ? reply.message_id : 0);
  const teks = tg.pesanKonfirmasi(j, draf, drafId);
  if (teks.length > 4096) return kirim(chatId, 'Draf terlalu panjang untuk satu pesan Telegram. Pendekkan caption.');
  return kirim(chatId, teks, {
    reply_markup: { inline_keyboard: [[
      { text: '✅ Sudah cek fakta — Jadwalkan', callback_data: 'ok' },
      { text: '✖ Batal', callback_data: 'batal' }
    ]] }
  });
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

async function tombol(q) {
  const chatId = q.message.chat.id;
  const msgId = q.message.message_id;
  const ubah = text => api('editMessageText', { chat_id: chatId, message_id: msgId, text: String(text).slice(0, 4096) });
  if (q.data === 'jadwal') {
    await api('answerCallbackQuery', { callback_query_id: q.id });
    const draf = tg.bacaDraf(q.message.text);
    // Kunci sementara supaya satu draf tidak membuka beberapa proses jadwal sekaligus.
    await ubahTombolDraf(chatId, msgId, MARKUP_DRAF.menunggu);
    // force_reply membuka mode balas otomatis, jadi Koordinator cukup mengetik waktunya.
    return kirim(chatId, tg.pesanPilihJadwal(draf, msgId), { reply_markup: { force_reply: true, input_field_placeholder: 'besok 19:00' } });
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
    captionFacebook: k.draf.facebook.slice(0, 5000), captionThreads: k.draf.threads.slice(0, 500), utas: [], mediaUrl: ''
  };
  const { akun, pesan } = await akunZernio(k.platforms);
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

    const p = tg.bacaPerintah(msg && msg.text);
    const balasPilih = msg && msg.reply_to_message && String(msg.reply_to_message.text || '').startsWith('PILIH JADWAL');
    if (!p && balasPilih) { await perintahJadwal(chatId, msg.text, msg.reply_to_message); return selesai(); }
    if (!p) {
      if (msg && msg.text) await kirim(chatId, 'Ketik /bantuan untuk melihat cara memakai bot. Untuk menjadwalkan, tekan "📅 Jadwalkan" di bawah pesan DRAF.');
      return selesai();
    }
    if (p.cmd === 'start' || p.cmd === 'bantuan' || p.cmd === 'help') await kirim(chatId, tg.BANTUAN + `\n\nID chat ini: ${chatId}`);
    else if (p.cmd === 'antrean' || p.cmd === 'antrian') await perintahAntrean(chatId);
    else if (p.cmd === 'draf') await perintahDraf(chatId, p.args.slice(0, 1500));
    else if (p.cmd === 'tulis') {
      if (!p.args) await kirim(chatId, 'Tulis teksnya setelah /tulis. Contoh: /tulis Selamat pagi teman-teman...');
      else await kirim(chatId, 'DRAF MANUAL · tekan "📅 Jadwalkan" untuk menjadwalkan\n\n' + tg.PENANDA.facebook + '\n' + tg.bacaDraf(p.args).facebook + '\n\n' + tg.PENANDA.threads + '\n' + tg.bacaDraf(p.args).threads, TOMBOL_JADWAL);
    } else if (p.cmd === 'jadwal') await perintahJadwal(chatId, p.args, msg.reply_to_message);
    else await kirim(chatId, 'Perintah tidak dikenal. Ketik /bantuan.');
  } catch (err) {
    console.error('[telegram]', err);
    await kirim(chatId, '❌ Terjadi kesalahan di server. Coba lagi.').catch(() => {});
  }
  // Selalu 200 supaya Telegram tidak mengirim ulang update yang sama.
  return selesai();
};
