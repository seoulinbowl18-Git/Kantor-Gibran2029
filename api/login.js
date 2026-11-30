'use strict';
const { send, safeEqual, configProblem, sessionCookie, badRequestSource } = require('./_lib');

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Metode tidak diizinkan.' }); }
  const config = configProblem(['DASHBOARD_PASSWORD', 'SESSION_SECRET']);
  if (config) return send(res, 500, { error: config });
  const source = badRequestSource(req);
  if (source) return send(res, 403, { error: source });

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password || !safeEqual(password, process.env.DASHBOARD_PASSWORD)) {
    await sleep(800); // memperlambat tebak-tebakan kata sandi
    return send(res, 401, { error: 'Kata sandi salah.' });
  }
  res.setHeader('Set-Cookie', sessionCookie());
  return send(res, 200, { masuk: true });
};
