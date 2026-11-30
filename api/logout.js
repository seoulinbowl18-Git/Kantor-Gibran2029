'use strict';
const { send, clearCookie } = require('./_lib');

module.exports = (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Metode tidak diizinkan.' }); }
  res.setHeader('Set-Cookie', clearCookie());
  return send(res, 200, { masuk: false });
};
