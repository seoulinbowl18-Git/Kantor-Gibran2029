'use strict';
const { send, guard } = require('./_lib');
const { env, gemini, kirimWa, idLaporan } = require('../lib/util');
const { buatPermintaan, teksGemini, rapikanLaporan } = require('../lib/marketing');

module.exports = async (req, res) => {
  if (guard(req, res, ['GEMINI_API_KEY'])) return;
  const perintah = typeof req.body?.perintah === 'string' ? req.body.perintah.trim() : '';
  if (!perintah || perintah.length > 1500) return send(res, 400, { error: 'Perintah wajib diisi, maksimal 1500 karakter.' });

  const id = idLaporan();
  const r = await gemini(env('GEMINI_MODEL'), buatPermintaan(perintah));
  const { balasan, waText } = rapikanLaporan({
    raw: r.ok ? teksGemini(r.data) : '', galat: r.ok ? '' : r.pesan, perintah, id, dashboardUrl: env('DASHBOARD_URL')
  });
  if (!r.ok) console.error(`[marketing #${id}] Gemini ${r.pesan}`);
  // Laporan tetap dikirim ke WA walau gagal, supaya Manager tahu statusnya.
  balasan.wa = await kirimWa(waText);
  return send(res, 200, balasan);
};
