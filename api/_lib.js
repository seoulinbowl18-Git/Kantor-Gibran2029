'use strict';
// Helper sesi dan keamanan untuk fungsi /api. File berawalan "_" tidak dijadikan endpoint oleh Vercel.
const crypto = require('crypto');

const COOKIE = 'soraya_sesi';
const SESSION_HOURS = 12;

const hash = text => crypto.createHash('sha256').update(String(text)).digest();
const sign = text => crypto.createHmac('sha256', process.env.SESSION_SECRET).update(text).digest('base64url');

// Bandingkan teks tanpa membocorkan panjang atau isi lewat waktu respons.
const safeEqual = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

// Mengembalikan pesan kalau env var wajib belum diisi atau terlalu lemah.
function configProblem(names) {
  const missing = names.filter(n => !process.env[n]);
  if (missing.length) return `Server belum dikonfigurasi: isi ${missing.join(', ')} di Environment Variables Vercel.`;
  if (names.includes('DASHBOARD_PASSWORD') && process.env.DASHBOARD_PASSWORD.length < 12) return 'DASHBOARD_PASSWORD minimal 12 karakter.';
  if (names.includes('SESSION_SECRET') && process.env.SESSION_SECRET.length < 32) return 'SESSION_SECRET minimal 32 karakter.';
  if (names.includes('CRON_SECRET') && process.env.CRON_SECRET.length < 16) return 'CRON_SECRET minimal 16 karakter.';
  return '';
}

function readCookie(req, name) {
  const found = String(req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : '';
}

function sessionCookie() {
  const exp = Date.now() + SESSION_HOURS * 3600e3;
  const token = `${exp}.${sign(String(exp))}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
}
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

function isLoggedIn(req) {
  if (!process.env.SESSION_SECRET) return false;
  const [exp, mac] = readCookie(req, COOKIE).split('.');
  if (!exp || !mac || !(Number(exp) > Date.now())) return false;
  return safeEqual(mac, sign(exp));
}

// Tolak permintaan lintas situs: harus JSON dan, kalau browser mengirim Origin, harus dari host ini.
function badRequestSource(req) {
  if (!String(req.headers['content-type'] || '').includes('application/json')) return 'Permintaan harus berformat JSON.';
  const origin = req.headers.origin;
  if (!origin) return '';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  try { return new URL(origin).host === host ? '' : 'Asal permintaan tidak diizinkan.'; }
  catch { return 'Asal permintaan tidak diizinkan.'; }
}

// Guard untuk endpoint yang butuh sesi Manager. Mengembalikan true kalau respons sudah dikirim.
function guard(req, res, envNames) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); send(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
  const config = configProblem(['SESSION_SECRET', ...envNames]);
  if (config) { send(res, 500, { error: config }); return true; }
  const source = badRequestSource(req);
  if (source) { send(res, 403, { error: source }); return true; }
  if (!isLoggedIn(req)) { send(res, 401, { error: 'Sesi berakhir. Silakan masuk lagi.' }); return true; }
  return false;
}

module.exports = { send, safeEqual, configProblem, sessionCookie, clearCookie, isLoggedIn, badRequestSource, guard };
