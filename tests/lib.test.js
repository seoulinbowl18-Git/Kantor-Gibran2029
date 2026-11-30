'use strict';
// Jalankan: npm test (atau node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const { rapikanLaporan, buatPermintaan, SYSTEM } = require('../lib/marketing');
const { siapkanPost, hasilZernio, ringkasJadwal } = require('../lib/jadwal');

const NOW = new Date('2026-11-30T01:00:00Z');
const besok = new Date(NOW.getTime() + 2 * 864e5).toISOString().slice(0, 10);
const akun = { facebook: 'fb1', threads: 'th1' };

test('prompt: memuat pengaman konten politik', () => {
  for (const frasa of ['BUKAN akun resmi', 'JANGAN mengarang kutipan', 'perlu_dicek', 'Jangan menyerang', 'ajakan memilih']) {
    assert.ok(SYSTEM.includes(frasa), frasa);
  }
  assert.equal(buatPermintaan('Program', NOW).generationConfig.responseMimeType, 'application/json');
});

test('laporan: field riset, utas, dan daftar wajib dicek masuk ke WA', () => {
  const ai = {
    analyst: { ringkasan: 'Fokus program pendidikan.', isu_utama: 'Pendidikan', rekam_jejak: ['X (sumber: berita 2024)'], perlu_dicek: ['Angka penerima program'] },
    content: { tema: 'Inspirasi', hari: [{ hari: 1, format: 'Utas', judul: 'J', hook: 'H' }] },
    sosmed: { posts: [{ hari: 1, jam_wib: '19:00', caption_facebook: 'FB', caption_threads: 'TH', utas_threads: ['1/3 a', '2/3 b', '3/3 c'], hashtag: ['Gibran2029'] }] }
  };
  const { balasan, waText } = rapikanLaporan({ raw: JSON.stringify(ai), id: 'A1', now: NOW });
  assert.equal(balasan.status, 'berhasil');
  assert.deepEqual(balasan.sosmed.posts[0].utas_threads, ['1/3 a', '2/3 b', '3/3 c']);
  assert.deepEqual(balasan.analyst.perlu_dicek, ['Angka penerima program']);
  assert.match(waText, /Wajib dicek sebelum posting/);
  assert.match(waText, /belum terposting/);
});

test('laporan: JSON rusak dan Gemini error → gagal', () => {
  assert.equal(rapikanLaporan({ raw: 'teks', now: NOW }).balasan.status, 'gagal');
  assert.match(rapikanLaporan({ galat: 'HTTP 429', now: NOW }).balasan.masalah, /429/);
});

test('jadwal: Facebook + Threads satu postingan dengan media', () => {
  const { siap, ditolak } = siapkanPost([
    { hari: 1, tanggal: besok, jam: '19:00', platforms: ['facebook', 'threads'], captionFacebook: 'FB', captionThreads: 'TH', utas: [], mediaUrl: 'https://cdn/x.jpg' }
  ], akun, NOW.getTime());
  assert.equal(ditolak.length, 0);
  assert.deepEqual(siap.map(s => s.platform), ['facebook', 'threads']);
  assert.deepEqual(siap[0].body.mediaItems, [{ type: 'image', url: 'https://cdn/x.jpg' }]);
  assert.equal(siap[1].body.platforms[0].platformSpecificData, undefined);
});

test('jadwal: utas Threads memakai threadItems, media di item pertama', () => {
  const { siap } = siapkanPost([
    { hari: 1, tanggal: besok, jam: '19:00', platforms: ['threads'], captionThreads: 'abaikan', utas: ['1/3 a', '2/3 b', '3/3 c'], mediaUrl: 'https://cdn/x.jpg' }
  ], akun, NOW.getTime());
  const entry = siap[0].body.platforms[0];
  assert.equal(siap[0].body.content, '1/3 a');
  assert.equal(siap[0].body.mediaItems, undefined);
  assert.deepEqual(entry.platformSpecificData.threadItems, [
    { content: '1/3 a', mediaItems: [{ type: 'image', url: 'https://cdn/x.jpg' }] }, { content: '2/3 b' }, { content: '3/3 c' }
  ]);
  assert.equal(siap[0].utas, 3);
});

test('jadwal: validasi akun hilang, utas terlalu pendek/panjang, jadwal lampau', () => {
  const panjang = 'x'.repeat(501);
  const { ditolak } = siapkanPost([
    { hari: 1, tanggal: besok, jam: '19:00', platforms: ['facebook'], captionFacebook: 'FB', utas: [] },
    { hari: 2, tanggal: besok, jam: '19:00', platforms: ['threads'], utas: ['satu saja'] },
    { hari: 3, tanggal: besok, jam: '19:00', platforms: ['threads'], utas: ['a', panjang] },
    { hari: 4, tanggal: '2020-01-01', jam: '19:00', platforms: ['threads'], captionThreads: 'x', utas: [] }
  ], { facebook: '', threads: 'th1' }, NOW.getTime());
  assert.deepEqual(ditolak.map(d => d.alasan), [
    'Akun Facebook tidak ditemukan di Zernio.', 'Utas minimal 2 bagian.', 'Ada bagian utas yang melebihi 500 karakter.', 'Jadwal minimal 5 menit dari sekarang.'
  ]);
});

test('jadwal: 409 dihitung terjadwal dan ringkasan menyebut utas', () => {
  const item = { hari: 1, platform: 'threads', tanggal: besok, jam: '19:00', utas: 3 };
  const h = hasilZernio(item, { ok: false, status: 409, data: { details: { existingPostId: 'lama' } } });
  assert.equal(h.ok, true);
  const { waText, balasan } = ringkasJadwal({ hasil: [h], ditolak: [], id: 'Z', now: NOW });
  assert.equal(balasan.status, 'berhasil');
  assert.match(waText, /Threads \(utas 3 bagian\)/);
});

test('akun Zernio: diambil otomatis dari /v1/accounts, env menang', async () => {
  const asli = global.fetch;
  process.env.ZERNIO_API_KEY = 'sk';
  global.fetch = async () => new Response(JSON.stringify({ accounts: [
    { _id: 'th-auto', platform: 'threads' }, { _id: 'fb-auto', platform: 'facebook' }, { _id: 'x1', platform: 'twitter' }
  ] }), { status: 200 });
  try {
    const { akunZernio } = require('../lib/util');
    assert.deepEqual((await akunZernio(['facebook', 'threads'])).akun, { facebook: 'fb-auto', threads: 'th-auto' });
    process.env.ZERNIO_FACEBOOK_ID = 'fb-env';
    assert.equal((await akunZernio(['facebook', 'threads'])).akun.facebook, 'fb-env');
  } finally {
    global.fetch = asli;
    delete process.env.ZERNIO_FACEBOOK_ID;
  }
});

test('versi per akun: prompt melarang fakta baru dan hasil disaring per target', () => {
  const { buatPermintaanVersi, bacaVersi } = require('../lib/marketing');
  const target = [{ key: 'a1', platform: 'threads', nama: 'Relawan Solo' }];
  const req = buatPermintaanVersi({ facebook: 'FB', threads: 'TH' }, target);
  assert.match(req.systemInstruction.parts[0].text, /JANGAN menambah fakta/);
  assert.match(req.systemInstruction.parts[0].text, /JANGAN berpura-pura menjadi warga biasa/);
  const v = bacaVersi(JSON.stringify({ versi: [{ key: 'a1', teks: 'x'.repeat(600) }, { key: 'zz', teks: 'abaikan' }] }), target);
  assert.deepEqual(Object.keys(v), ['a1']);
  assert.equal(v.a1.length, 500);
  assert.deepEqual(bacaVersi('bukan json', target), {});
});

test('video: prompt Flow dilarang menampilkan orang nyata dan selalu diberi batasan', () => {
  const { SYSTEM_VIDEO, buatPermintaanVideo, rapikanVideo } = require('../lib/marketing');
  assert.match(SYSTEM_VIDEO, /TIDAK BOLEH menampilkan Gibran/);
  assert.equal(buatPermintaanVideo('taman').generationConfig.responseMimeType, 'application/json');
  const v = rapikanVideo(JSON.stringify({ judul: 'J', adegan: [
    { no: 1, prompt_flow: 'Golden hour park in Solo, slow dolly' },
    { no: 2, prompt_flow: 'Market stalls, hands only, no recognizable faces, no text, no logos.' },
    { no: 3, prompt_flow: '' }
  ], caption: 'C', hashtag: ['Taman'] }));
  assert.equal(v.adegan.length, 2);
  assert.ok(v.adegan.every(a => a.prompt.endsWith('no recognizable faces, no text, no logos.')));
  assert.equal(v.adegan[1].prompt.match(/no recognizable faces/g).length, 1);
  assert.deepEqual(v.hashtag, ['#Taman']);
  assert.equal(rapikanVideo('bukan json'), null);
});
