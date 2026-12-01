'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const tg = require('../lib/telegram');

const NOW = Date.parse('2026-11-30T07:00:00Z'); // 14:00 WIB

test('telegram: baca perintah, termasuk @NamaBot', () => {
  assert.deepEqual(tg.bacaPerintah('/jadwal@GibranBot besok 19:00'), { cmd: 'jadwal', args: 'besok 19:00' });
  assert.equal(tg.bacaPerintah('halo'), null);
});

test('telegram: baca jadwal', () => {
  assert.deepEqual(tg.bacaJadwal('besok 19:00', NOW), { tanggal: '2026-12-01', jam: '19:00', platforms: ['facebook', 'threads'] });
  assert.deepEqual(tg.bacaJadwal('02-12-2026 8.30 fb', NOW), { tanggal: '2026-12-02', jam: '08:30', platforms: ['facebook'] });
  assert.match(tg.bacaJadwal('2026-11-30 14:02', NOW).galat, /5 menit/);
  assert.match(tg.bacaJadwal('besok', NOW).galat, /wajib/);
  assert.match(tg.bacaJadwal('besok 19:00 ig', NOW).galat, /Tidak paham/);
});

test('telegram: draf -> konfirmasi -> dibaca ulang utuh', () => {
  const draf = tg.pesanDraf({ hari: 1, jam_wib: '19:00', caption_facebook: 'Halo FB', caption_threads: 'Halo TH', hashtag: ['#A'] }, 'X1', '2026-12-01');
  const d = tg.bacaDraf(draf);
  assert.deepEqual(d, { facebook: 'Halo FB\n\n#A', threads: 'Halo TH' });
  const k = tg.bacaKonfirmasi(tg.pesanKonfirmasi({ tanggal: '2026-12-01', jam: '19:00', platforms: ['threads'] }, d));
  assert.deepEqual(k, { tanggal: '2026-12-01', jam: '19:00', platforms: ['threads'], draf: { facebook: '', threads: 'Halo TH' }, drafId: 0, akun: null });
  assert.equal(tg.bacaKonfirmasi('teks biasa'), null);
  assert.deepEqual(tg.bacaDraf('teks sendiri'), { facebook: 'teks sendiri', threads: 'teks sendiri' });
});

test('telegram: daftar chat yang diizinkan wajib diisi', () => {
  assert.equal(tg.chatDiizinkan(123, ''), false);
  assert.equal(tg.chatDiizinkan(123, '99, 123'), true);
  assert.equal(tg.chatDiizinkan(-100, '123'), false);
});

test('telegram: format waktu longgar ("hari ini", "jam", titik)', () => {
  assert.deepEqual(tg.bacaJadwal('Hari ini 18.00', NOW), { tanggal: '2026-11-30', jam: '18:00', platforms: ['facebook', 'threads'] });
  assert.deepEqual(tg.bacaJadwal('besok jam 19:00 WIB', NOW), { tanggal: '2026-12-01', jam: '19:00', platforms: ['facebook', 'threads'] });
});

test('telegram: pesan PILIH JADWAL membawa caption utuh', () => {
  const d = { facebook: 'FB\n\n#A', threads: 'TH' };
  const t = tg.pesanPilihJadwal(d);
  assert.ok(t.startsWith('PILIH JADWAL'));
  assert.deepEqual(tg.bacaDraf(t), d);
});

test('telegram: ID draf ikut dari PILIH JADWAL ke KONFIRMASI', () => {
  const d = { facebook: 'FB', threads: 'TH' };
  assert.equal(tg.bacaDrafId(tg.pesanPilihJadwal(d, 77)), 77);
  const k = tg.bacaKonfirmasi(tg.pesanKonfirmasi({ tanggal: '2026-12-01', jam: '19:00', platforms: ['facebook'] }, d, 77));
  assert.equal(k.drafId, 77);
  assert.equal(tg.bacaDrafId('DRAF Hari 1 tanpa id'), 0);
});

test('telegram: antrean hanya jadwal mendatang, urut, dan tandai dobel', () => {
  const data = { posts: [
    { _id: 'a', content: 'Sama', status: 'scheduled', scheduledFor: '2026-12-01T00:15:00', platforms: [{ platform: 'facebook' }] },
    { _id: 'b', content: 'Sama', status: 'scheduled', scheduledFor: '2026-12-01T00:00:00', platforms: [{ platform: 'facebook' }] },
    { _id: 'c', content: 'Beda', status: 'scheduled', scheduledFor: '2026-12-01T07:00:00Z', platforms: [{ platform: 'threads' }] },
    { _id: 'd', content: 'Lama', status: 'published', scheduledFor: '2026-11-30T03:00:00Z', platforms: [{ platform: 'facebook' }] }
  ] };
  const r = tg.ringkasAntrean(data, NOW);
  assert.equal(r.jumlah, 3);
  assert.equal(r.dobel, 2);
  assert.ok(r.teks.indexOf('00.00') < r.teks.indexOf('00.15'));
  assert.ok(!r.teks.includes('Lama'));
  assert.match(tg.ringkasAntrean([], NOW).teks, /kosong/);
});

test('telegram: pilihan akun tersimpan di tombol dan akun ikut di konfirmasi', () => {
  const kb = tg.keyboardAkun([
    { id: 'aaa111', platform: 'facebook', nama: 'Gibran For 2029', on: true },
    { id: 'bbb222', platform: 'facebook', nama: 'Relawan Solo', on: false }
  ]);
  assert.equal(kb.inline_keyboard.at(-1)[0].callback_data, 'lanjut');
  assert.deepEqual(tg.bacaKeyboardAkun(kb).map(a => [a.id, a.on, a.platform, a.nama]),
    [['aaa111', true, 'facebook', 'Gibran For 2029'], ['bbb222', false, 'facebook', 'Relawan Solo']]);
  const t = tg.pesanKonfirmasi({ tanggal: '2026-12-01', jam: '19:00', platforms: ['facebook'] }, { facebook: 'Versi Solo', threads: '' }, 9, { id: 'bbb222', nama: 'Relawan Solo' });
  const k = tg.bacaKonfirmasi(t);
  assert.deepEqual(k.akun, { id: 'bbb222', nama: 'Relawan Solo', platform: 'facebook' });
  assert.equal(k.draf.facebook, 'Versi Solo');
  assert.equal(k.drafId, 9);
});

test('telegram: utas dipecah per baris kosong, diberi nomor, dan terbaca ulang utuh', () => {
  const utas = tg.pecahUtas('Bagian satu.\n\nBagian dua\nmasih dua.\n\n  \nBagian tiga.');
  assert.deepEqual(utas, ['1/3 Bagian satu.', '2/3 Bagian dua\nmasih dua.', '3/3 Bagian tiga.']);
  assert.deepEqual(tg.pecahUtas('1/2 a\n\n2/2 b'), ['1/2 a', '2/2 b']);
  const draf = tg.bacaDraf(tg.pesanDrafUtas(utas));
  assert.deepEqual(draf.utas, utas);
  const k = tg.bacaKonfirmasi(tg.pesanKonfirmasi({ tanggal: '2026-12-02', jam: '19:00', platforms: ['threads'] }, draf, 5));
  assert.deepEqual(k.platforms, ['threads']);
  assert.deepEqual(k.draf.utas, utas);
  assert.equal(k.drafId, 5);
  assert.deepEqual(tg.bacaDraf(tg.pesanPilihJadwal(draf, 5)).utas, utas);
});

test('telegram: foto ikut terbawa dari draf sampai konfirmasi', () => {
  const draf = { facebook: 'FB', threads: 'TH', foto: 'https://cdn.zernio.com/x.jpg' };
  const d = tg.bacaDraf(tg.pesanDrafFoto(draf));
  assert.deepEqual(d, draf);
  assert.equal(tg.bacaDraf(tg.pesanMintaFoto({ facebook: 'FB', threads: 'TH' }, 7)).facebook, 'FB');
  const k = tg.bacaKonfirmasi(tg.pesanKonfirmasi({ tanggal: '2026-12-02', jam: '19:00', platforms: ['facebook'] }, d, 7));
  assert.equal(k.draf.foto, 'https://cdn.zernio.com/x.jpg');
  const u = tg.bacaDraf(tg.pesanDrafFoto({ facebook: '', threads: '1/2 a', utas: ['1/2 a', '2/2 b'], foto: 'https://cdn.zernio.com/y.jpg' }));
  assert.deepEqual(u.utas, ['1/2 a', '2/2 b']);
  assert.equal(u.foto, 'https://cdn.zernio.com/y.jpg');
});
