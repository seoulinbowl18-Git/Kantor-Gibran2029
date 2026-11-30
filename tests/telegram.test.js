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
  assert.deepEqual(k, { tanggal: '2026-12-01', jam: '19:00', platforms: ['threads'], draf: { facebook: '', threads: 'Halo TH' } });
  assert.equal(tg.bacaKonfirmasi('teks biasa'), null);
  assert.deepEqual(tg.bacaDraf('teks sendiri'), { facebook: 'teks sendiri', threads: 'teks sendiri' });
});

test('telegram: daftar chat yang diizinkan wajib diisi', () => {
  assert.equal(tg.chatDiizinkan(123, ''), false);
  assert.equal(tg.chatDiizinkan(123, '99, 123'), true);
  assert.equal(tg.chatDiizinkan(-100, '123'), false);
});
