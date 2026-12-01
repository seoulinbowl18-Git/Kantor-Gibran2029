'use strict';
// Membuat narasi suara (Gemini TTS) per kalimat, lalu menggabungkannya dengan video 22 detik bermusik.
// Jalankan:  GEMINI_API_KEY=... node video-konten/buat-narasi.js
// Butuh: ffmpeg. Hasil: video-konten/wapres-pengganti-uud1945-narasi.mp4
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const KEY = (process.env.GEMINI_API_KEY || '').trim();
if (!KEY) { console.error('GEMINI_API_KEY belum ada di environment.'); process.exit(1); }

const DIR = __dirname;
const TMP = path.join(DIR, '.narasi-tmp');
fs.mkdirSync(TMP, { recursive: true });
const VIDEO = path.join(DIR, 'wapres-pengganti-uud1945.mp4'); // versi tanpa suara, 22 dtk
const OUT = path.join(DIR, 'wapres-pengganti-uud1945-narasi.mp4');
const DUR = 22;
const MODELS = (process.env.TTS_MODEL || 'gemini-2.5-flash-preview-tts,gemini-2.5-pro-preview-tts').split(',');
const VOICE = process.env.TTS_VOICE || 'Charon'; // suara pria, informatif

const GAYA = 'Bacakan dalam bahasa Indonesia dengan suara pria dewasa, gaya pembaca berita televisi: tegas, jelas, profesional, intonasi natural, tempo sedang-cepat. Teks: ';
// [mulai, batas akhir] dalam detik — sesuai animasi video 22 detik.
const NASKAH = [
  [0.4, 4.3, 'Kursi Wakil Presiden kini kosong. Bagaimana penggantinya dipilih?'],
  [4.6, 8.3, 'Aturannya di Pasal 8 ayat 2, U U D empat lima.'],
  [8.6, 15.3, 'Presiden mengusulkan dua calon. M P R memilih satu, paling lambat enam puluh hari.'],
  [15.6, 18.8, 'Kawal prosesnya dengan informasi resmi, bukan hoaks.'],
  [19.2, 21.6, 'Gibran For 2029.']
];

async function tts(teks) {
  let pesan = '';
  for (const model of MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: GAYA + teks }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } } }
      })
    });
    const data = await res.json().catch(() => ({}));
    const part = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
    if (res.ok && part) return Buffer.from(part.inlineData.data, 'base64'); // PCM 16-bit, 24 kHz, mono
    pesan = `${model}: HTTP ${res.status} ${data?.error?.message || ''}`.slice(0, 200);
    console.error('  gagal', pesan);
  }
  throw new Error('Semua model TTS gagal. ' + pesan);
}

const dur = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

(async () => {
  const klip = [];
  for (const [i, [mulai, akhir, teks]] of NASKAH.entries()) {
    console.log(`Kalimat ${i + 1}: ${teks}`);
    const pcm = await tts(teks);
    const raw = path.join(TMP, `k${i}.pcm`), wav = path.join(TMP, `k${i}.wav`), fit = path.join(TMP, `k${i}-fit.wav`);
    fs.writeFileSync(raw, pcm);
    // Potong hening di awal/akhir, normalkan volume.
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', raw, '-af',
      'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-15:TP=-1.5',
      '-ar', '44100', wav]);
    // Kalau lebih panjang dari slotnya, percepat sedikit (maks 1,25x) agar pas dengan video.
    const slot = akhir - mulai, d = dur(wav);
    const tempo = Math.min(1.2, Math.max(1, d / slot));
    const batas = (i + 1 < NASKAH.length ? NASKAH[i + 1][0] - 0.1 : DUR - 0.1) - mulai;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-af', `atempo=${tempo.toFixed(3)},atrim=0:${batas.toFixed(2)},afade=t=out:st=${Math.max(0, batas - 0.15).toFixed(2)}:d=0.15`, fit]);
    if (d / tempo > batas) console.log(`  PERINGATAN: kalimat ${i + 1} terpotong ${(d / tempo - batas).toFixed(2)} dtk`);
    console.log(`  durasi ${d.toFixed(2)} dtk, slot ${slot.toFixed(2)} dtk, tempo x${tempo.toFixed(2)}`);
    klip.push({ file: fit, mulai });
  }
  // Campur: narasi di depan, musik video dikecilkan otomatis saat ada suara (ducking).
  const args = ['-v', 'error', '-y', '-i', path.join(DIR, 'wapres-pengganti-uud1945-musik.mp4')];
  klip.forEach(k => args.push('-i', k.file));
  const f = klip.map((k, i) => `[${i + 1}:a]adelay=${Math.round(k.mulai * 1000)}|${Math.round(k.mulai * 1000)},aformat=channel_layouts=stereo[v${i}]`);
  f.push(klip.map((_, i) => `[v${i}]`).join('') + `amix=inputs=${klip.length}:normalize=0,apad,atrim=0:${DUR}[vo]`);
  f.push('[vo]asplit=2[vo1][vo2]');
  f.push('[0:a]volume=1.0[mus]');
  f.push('[mus][vo1]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=400[duck]');
  f.push('[duck][vo2]amix=inputs=2:normalize=0,alimiter=limit=0.95[out]');
  args.push('-filter_complex', f.join(';'), '-map', '0:v', '-map', '[out]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', String(DUR), '-movflags', '+faststart', OUT);
  execFileSync('ffmpeg', args);
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('Selesai:', OUT);
})().catch(e => { console.error(e.message); process.exit(1); });
