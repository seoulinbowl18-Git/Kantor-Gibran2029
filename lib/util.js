'use strict';
// Helper bersama untuk layanan luar: Gemini, Fonnte (WhatsApp), Zernio.
// Semua kunci dibaca dari Environment Variables Vercel, tidak pernah dikirim ke browser.

const DEFAULTS = {
  GEMINI_MODEL: 'gemini-3.5-flash-lite'
};
const env = name => (process.env[name] || DEFAULTS[name] || '').trim();

const formatWib = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
});
const waktuWib = (d = new Date()) => formatWib.format(d);
// ID pendek untuk mencocokkan laporan WA dengan dashboard dan log Vercel.
const idLaporan = () => Date.now().toString(36).slice(-6).toUpperCase();

async function fetchJson(url, options = {}, timeoutMs = 30000) {
  let res;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const timeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { ok: false, status: 0, data: null, pesan: timeout ? `tidak membalas dalam ${Math.round(timeoutMs / 1000)} detik` : 'tidak bisa dihubungi' };
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* bukan JSON */ }
  const pesan = res.ok ? '' : `HTTP ${res.status}` + (data && (data.error?.message || data.error || data.message || data.reason)
    ? ' - ' + String(data.error?.message || data.error || data.message || data.reason).slice(0, 200)
    : text ? ' - ' + text.slice(0, 200) : '');
  return { ok: res.ok, status: res.status, data, text, pesan };
}

function gemini(model, body, timeoutMs = 45000) {
  return fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env('GEMINI_API_KEY') },
    body: JSON.stringify(body)
  }, timeoutMs);
}

// Kirim WA ke Manager. Tidak pernah melempar error: kegagalan WA tidak boleh menggagalkan pekerjaan utama.
async function kirimWa(message) {
  if (!env('FONNTE_TOKEN') || !env('WA_MANAGER')) {
    return { terkirim: false, info: 'WhatsApp belum diatur: isi FONNTE_TOKEN dan WA_MANAGER di Vercel.' };
  }
  const r = await fetchJson('https://api.fonnte.com/send', {
    method: 'POST',
    headers: { Authorization: env('FONNTE_TOKEN'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ target: env('WA_MANAGER'), message: String(message).slice(0, 4000) }).toString()
  }, 15000);
  if (r.ok && r.data && r.data.status === true) return { terkirim: true, info: 'Terkirim ke WhatsApp Manager.' };
  return { terkirim: false, info: 'WhatsApp gagal: ' + ((r.data && r.data.reason) || r.pesan || 'tidak ada balasan dari Fonnte') };
}

function zernio(path, { method = 'POST', body, headers = {} } = {}, timeoutMs = 20000) {
  return fetchJson('https://zernio.com/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env('ZERNIO_API_KEY'), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  }, timeoutMs);
}

// Akun Zernio per platform. Nilai env ZERNIO_<PLATFORM>_ID dipakai kalau diisi;
// kalau tidak, diambil otomatis dari GET /v1/accounts (akun pertama per platform).
async function akunZernio(platforms) {
  const akun = {};
  platforms.forEach(p => { akun[p] = env('ZERNIO_' + p.toUpperCase() + '_ID'); });
  if (platforms.every(p => akun[p])) return { akun, pesan: '' };
  const r = await zernio('/v1/accounts', { method: 'GET' });
  if (!r.ok) return { akun, pesan: 'Daftar akun Zernio tidak bisa diambil: ' + r.pesan };
  const list = Array.isArray(r.data) ? r.data : (r.data && r.data.accounts) || [];
  platforms.forEach(p => {
    if (akun[p]) return;
    const a = list.find(x => x && x.platform === p && x.isActive !== false);
    if (a) akun[p] = String(a._id || a.id || '');
  });
  return { akun, pesan: '' };
}

// Semua akun aktif per platform (untuk memilih beberapa akun). Nama dibaca toleran dari beberapa kemungkinan field.
async function daftarAkun(platforms) {
  const r = await zernio('/v1/accounts', { method: 'GET' });
  if (!r.ok) return { akun: [], pesan: 'Daftar akun Zernio tidak bisa diambil: ' + r.pesan };
  const list = Array.isArray(r.data) ? r.data : (r.data && r.data.accounts) || [];
  const akun = list
    .filter(x => x && platforms.includes(x.platform) && x.isActive !== false)
    .map(x => ({
      id: String(x._id || x.id || ''),
      platform: x.platform,
      nama: String(x.displayName || x.name || x.username || x.platformUsername || x.handle || x._id || '').slice(0, 40)
    }))
    .filter(x => x.id);
  return { akun, pesan: '' };
}

// Unggah foto (Buffer) ke penyimpanan Zernio. Mengembalikan { ok, url } atau { ok:false, pesan }.
async function unggahZernio(buffer, mimeType, namaFile) {
  const pre = await zernio('/v1/media/presign', { body: { filename: namaFile, contentType: mimeType } });
  if (!pre.ok || !pre.data?.uploadUrl || !pre.data?.publicUrl) return { ok: false, pesan: 'Zernio menolak permintaan upload: ' + (pre.pesan || 'balasan tidak lengkap') };
  const put = await fetchJson(pre.data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: buffer }, 30000);
  if (!put.ok) return { ok: false, pesan: 'Upload foto ke Zernio gagal: ' + put.pesan };
  return { ok: true, url: pre.data.publicUrl };
}

module.exports = { unggahZernio, env, akunZernio, daftarAkun, waktuWib, idLaporan, fetchJson, gemini, kirimWa, zernio };
