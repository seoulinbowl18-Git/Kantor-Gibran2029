'use strict';
// Tim Relawan Digital: susun permintaan ke Gemini dan rapikan jawabannya menjadi laporan + pesan WhatsApp.
const { waktuWib } = require('./util');

const SYSTEM = `Kamu adalah Tim Relawan Digital untuk halaman pendukung "Gibran For 2029". Ini halaman relawan/member, BUKAN akun resmi Gibran Rakabuming Raka, pemerintah, maupun partai. Kerjakan tiga peran (Riset & Cek Fakta, Content, Sosmed) dalam SATU jawaban berbahasa Indonesia.

ATURAN KERAS (wajib dipatuhi)
- Balas HANYA dengan satu objek JSON valid sesuai skema di bawah. Tanpa teks lain, tanpa markdown.
- Tulis sebagai relawan pendukung. JANGAN menulis seolah-olah kamu Gibran, keluarganya, juru bicaranya, atau pejabat resmi. Jangan memakai kata "saya" sebagai Gibran.
- JANGAN mengarang kutipan, angka, tanggal, hasil survei, atau peristiwa. Hanya pakai fakta yang diketahui publik secara luas. Setiap poin rekam jejak wajib menyebut sumber umumnya (contoh: "situs resmi Wakil Presiden", "pemberitaan nasional 2024").
- Pengetahuanmu bisa tidak terbaru. Semua klaim yang spesifik, terbaru, atau tidak kamu yakini WAJIB dimasukkan ke "perlu_dicek" agar diverifikasi manusia sebelum diposting.
- Jangan menyerang, merendahkan, atau menyebut lawan politik. Jangan SARA, ujaran kebencian, hoaks, atau disinformasi.
- Jangan membuat ajakan memilih/mencoblos, nomor urut, atau materi yang menyerupai kampanye resmi pemilu. Fokus pada program, kinerja, rekam jejak, dan nilai inspiratif.
- Jangan menjanjikan apa pun atas nama Gibran.
- Gaya: informatif (program dan rekam jejak) dan inspiratif; santun, hangat, mudah dipahami, menyapa pembaca dengan "kita"/"teman-teman".
- Rencana konten 3 hari kecuali perintah meminta jumlah lain (maksimal 7).

ATURAN PENULISAN
- Hook maksimal 12 kata, membuat orang berhenti scroll tanpa clickbait menyesatkan.
- caption_facebook: 80 sampai 200 kata, paragraf pendek dipisah baris kosong, tutup dengan ajakan diskusi yang sopan (misal "Bagaimana menurut teman-teman?"). Emoji secukupnya (maksimal 3). JANGAN tulis hashtag di caption.
- caption_threads: 1 sampai 3 kalimat, maksimal 400 karakter, gaya ngobrol, boleh diakhiri pertanyaan. Tanpa hashtag.
- utas_threads: 3 sampai 6 bagian untuk utas (thread) Threads yang bersambung. Bagian pertama = hook, bagian terakhir = kesimpulan/ajakan diskusi. Setiap bagian maksimal 450 karakter dan diawali penomoran "1/5", "2/5", dst. Tanpa hashtag.
- hashtag: 3 sampai 6 hashtag relevan dan netral, tiap item diawali #.
- jam_wib format HH:MM (24 jam).
- Format konten: Carousel, Foto, Video pendek, atau Utas. Untuk Video pendek isi "skrip" per adegan (total 15 sampai 45 detik) dan kosongkan "slide". Untuk Carousel isi "slide" (5 sampai 7 slide) dan kosongkan "skrip". Untuk Foto/Utas boleh kosongkan keduanya.

SKEMA JSON
{
  "analyst": {
    "ringkasan": "2 sampai 3 kalimat inti pesan minggu ini",
    "isu_utama": "tema/isu yang diangkat dan alasannya",
    "poin_program": ["program atau gagasan yang dibahas, ringkas"],
    "rekam_jejak": ["fakta rekam jejak + (sumber: ...)"],
    "perlu_dicek": ["klaim yang wajib diverifikasi manusia sebelum diposting"],
    "catatan": "hal yang perlu diperhatikan, misal sensitivitas isu"
  },
  "content": {
    "tema": "tema besar minggu ini",
    "hari": [
      {
        "hari": 1,
        "format": "Carousel | Foto | Video pendek | Utas",
        "judul": "judul internal konten",
        "hook": "kalimat pembuka",
        "skrip": [ { "waktu": "0-3", "visual": "apa yang ditampilkan", "teks_layar": "teks di layar", "voiceover": "yang diucapkan" } ],
        "slide": ["isi tiap slide"],
        "cta": "ajakan di akhir konten"
      }
    ]
  },
  "sosmed": {
    "posts": [
      {
        "hari": 1,
        "jam_wib": "19:00",
        "caption_facebook": "caption Facebook siap posting",
        "caption_threads": "teks Threads siap posting",
        "utas_threads": ["1/4 ...", "2/4 ...", "3/4 ...", "4/4 ..."],
        "hashtag": ["#Gibran2029"]
      }
    ]
  }
}`;

const DEFAULT_PERINTAH = 'Buat rencana konten minggu ini tentang program dan rekam jejak';

function buatPermintaan(perintah, now = new Date()) {
  const hari = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  return {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: 'Perintah Koordinator: ' + (perintah || DEFAULT_PERINTAH) + '\nHari ini: ' + hari + '. Konten Hari 1 tayang besok.' }] }],
    generationConfig: { temperature: 0.5, maxOutputTokens: 6000, responseMimeType: 'application/json' }
  };
}

const teksGemini = r => ((r && r.candidates && r.candidates[0] && r.candidates[0].content && r.candidates[0].content.parts) || [])
  .map(p => p.text || '').join('');

const str = v => (v == null ? '' : String(v).trim());
const list = v => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);
const arr = v => (Array.isArray(v) ? v : []);

// raw: teks jawaban AI; galat: pesan kalau Gemini gagal. Mengembalikan { balasan, waText }.
function rapikanLaporan({ raw = '', galat = '', perintah = DEFAULT_PERINTAH, id = '', dashboardUrl = '', now = new Date() }) {
  let data = null;
  let masalah = '';
  if (galat) masalah = 'Model AI gagal: ' + galat;
  else if (!raw) masalah = 'Model AI tidak mengirim jawaban.';
  else {
    const s = raw.replace(/```(?:json)?/gi, '');
    try { data = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); }
    catch { masalah = 'Jawaban AI bukan JSON yang valid, teks mentah disimpan di bagian Riset.'; }
  }

  const a = (data && data.analyst) || {};
  const analyst = {
    ringkasan: str(a.ringkasan) || (data ? '' : raw),
    isu_utama: str(a.isu_utama),
    poin_program: list(a.poin_program),
    rekam_jejak: list(a.rekam_jejak),
    perlu_dicek: list(a.perlu_dicek),
    catatan: str(a.catatan)
  };
  const c = (data && data.content) || {};
  const content = {
    tema: str(c.tema),
    hari: arr(c.hari).slice(0, 7).map((h, i) => ({
      hari: Number(h.hari) || i + 1,
      format: str(h.format),
      judul: str(h.judul),
      hook: str(h.hook),
      skrip: arr(h.skrip).map(k => ({ waktu: str(k.waktu), visual: str(k.visual), teks_layar: str(k.teks_layar), voiceover: str(k.voiceover) })),
      slide: list(h.slide),
      cta: str(h.cta)
    }))
  };
  const so = (data && data.sosmed) || {};
  const sosmed = {
    posts: arr(so.posts).slice(0, 7).map((p, i) => ({
      hari: Number(p.hari) || i + 1,
      jam_wib: str(p.jam_wib),
      caption_facebook: str(p.caption_facebook).slice(0, 5000),
      caption_threads: str(p.caption_threads).slice(0, 500),
      utas_threads: list(p.utas_threads).slice(0, 8).map(t => t.slice(0, 500)),
      hashtag: list(p.hashtag).map(t => '#' + t.replace(/^#+/, '').replace(/\s+/g, '')).slice(0, 8)
    }))
  };

  const lengkap = analyst.ringkasan && content.hari.length && sosmed.posts.length;
  const status = data && lengkap ? 'berhasil' : data ? 'sebagian' : 'gagal';
  if (data && !lengkap) masalah = 'Sebagian bagian laporan kosong. Coba kirim ulang perintah.';

  const label = { berhasil: '✅ Berhasil', sebagian: '⚠️ Sebagian', gagal: '❌ Gagal' }[status];
  const baris = [
    '*Laporan Tim Relawan Digital — Gibran For 2029*',
    'Status: ' + label,
    'Waktu: ' + waktuWib(now) + ' WIB',
    'ID laporan: #' + id,
    'Perintah: ' + perintah.slice(0, 200)
  ];
  if (masalah) baris.push('Catatan: ' + masalah);
  if (analyst.ringkasan) baris.push('', '*Riset & Cek Fakta*', analyst.ringkasan.slice(0, 700));
  if (analyst.isu_utama) baris.push('• Isu utama: ' + analyst.isu_utama);
  if (analyst.perlu_dicek.length) {
    baris.push('', '*⚠️ Wajib dicek sebelum posting*');
    analyst.perlu_dicek.forEach(t => baris.push('• ' + t));
  }
  if (content.hari.length) {
    baris.push('', '*Rencana Konten*' + (content.tema ? ' — ' + content.tema : ''));
    content.hari.forEach(h => baris.push('Hari ' + h.hari + ' · ' + (h.format || 'Konten') + ': ' + (h.judul || h.hook)));
  }
  if (sosmed.posts.length) {
    baris.push('', '*Draf Caption (belum terposting)*');
    sosmed.posts.forEach(p => baris.push('', '_Hari ' + p.hari + (p.jam_wib ? ' · ' + p.jam_wib + ' WIB' : '') + '_', p.caption_threads || p.caption_facebook.slice(0, 300)));
  }
  if (dashboardUrl) baris.push('', 'Cek fakta, edit, dan jadwalkan di: ' + dashboardUrl);

  return {
    balasan: { status, masalah, analyst, content, sosmed, executionId: id },
    waText: baris.join('\n').slice(0, 4000)
  };
}

// Versi per halaman: gaya disesuaikan dengan nama/fokus halaman, TANPA menambah fakta baru.
// Setiap versi tetap ditampilkan ke Koordinator dan wajib dikonfirmasi sebelum dijadwalkan.
function buatPermintaanVersi(dasar, target) {
  const sistem = `Kamu menyesuaikan draf media sosial untuk beberapa halaman pendukung "Gibran For 2029". Semua halaman adalah halaman relawan/pendukung yang terbuka, BUKAN akun resmi.
ATURAN KERAS:
- Balas HANYA JSON: {"versi":[{"key":"...","teks":"..."}]} untuk setiap target.
- Sesuaikan gaya, sapaan, dan sudut pandang dengan nama/fokus halaman (misal wilayah atau tema). Jangan menyalin kalimat yang sama persis.
- JANGAN menambah fakta, angka, kutipan, nama, atau peristiwa yang tidak ada di draf dasar. Boleh meringkas atau menghilangkan.
- Tulis sebagai relawan pendukung. JANGAN berpura-pura menjadi warga biasa yang tidak terkait, Gibran, atau pejabat.
- Tidak menyerang lawan, tidak SARA, tidak ajakan mencoblos.
- Facebook maksimal 1500 karakter dan boleh hashtag di akhir. Threads maksimal 450 karakter tanpa hashtag.`;
  const isi = 'DRAF DASAR FACEBOOK:\n' + (dasar.facebook || '-') + '\n\nDRAF DASAR THREADS:\n' + (dasar.threads || '-') +
    '\n\nTARGET:\n' + target.map(t => `- key ${t.key}: ${t.platform === 'facebook' ? 'Facebook' : 'Threads'}, halaman "${t.nama}"`).join('\n');
  return {
    systemInstruction: { parts: [{ text: sistem }] },
    contents: [{ role: 'user', parts: [{ text: isi }] }],
    generationConfig: { temperature: 0.7, maxOutputTokens: 4000, responseMimeType: 'application/json' }
  };
}

// Mengembalikan { key: teks } dari jawaban AI; key yang tidak valid diabaikan.
function bacaVersi(raw, target) {
  try {
    const s = String(raw || '').replace(/```(?:json)?/gi, '');
    const data = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
    const hasil = {};
    (Array.isArray(data.versi) ? data.versi : []).forEach(v => {
      const t = target.find(x => x.key === String(v && v.key));
      const teks = String((v && v.teks) || '').trim();
      if (t && teks) hasil[t.key] = teks.slice(0, t.platform === 'threads' ? 500 : 5000);
    });
    return hasil;
  } catch { return {}; }
}

// /video: rencana video pendek untuk dibuat MANUAL di Google Flow.
// Prompt visual hanya untuk suasana/benda/infografis: tanpa orang nyata yang bisa dikenali, terutama tokoh politik.
const SYSTEM_VIDEO = `Kamu membantu relawan halaman pendukung "Gibran For 2029" (BUKAN akun resmi) merencanakan video pendek 15-40 detik yang visualnya akan dibuat manual di Google Flow (AI video).
Balas HANYA JSON:
{"judul":"...","durasi_detik":30,"adegan":[{"no":1,"detik":"0-5","prompt_flow":"...","teks_layar":"...","voiceover":"..."}],"caption":"...","hashtag":["#..."],"perlu_dicek":["..."]}
ATURAN KERAS:
- prompt_flow dalam bahasa Inggris, sinematik dan spesifik (subjek, latar Indonesia, cahaya, gerak kamera, gaya), 1-3 kalimat, untuk 1 klip 5-8 detik.
- prompt_flow TIDAK BOLEH menampilkan Gibran, pejabat, tokoh politik, atau orang nyata mana pun; tidak ada wajah yang bisa dikenali, logo partai, nomor urut, atau atribut kampanye. Pakai suasana, benda, tangan, siluet dari jauh, keramaian tanpa wajah jelas, atau grafik/teks bergerak. Akhiri setiap prompt_flow dengan: "no recognizable faces, no text, no logos".
- Jangan membuat adegan yang seolah-olah rekaman dokumenter peristiwa nyata (misal "footage of the president opening..."). Visual adalah ilustrasi.
- teks_layar dan voiceover berbahasa Indonesia, sebagai relawan, tanpa mengarang kutipan, angka, atau peristiwa; klaim yang perlu diverifikasi masukkan ke perlu_dicek.
- Tidak menyerang lawan, tidak SARA, tidak ajakan mencoblos.
- 3 sampai 6 adegan. caption 40-120 kata, ditutup ajakan diskusi santun, tanpa hashtag (hashtag di field hashtag, 3-6 buah).`;

function buatPermintaanVideo(ide) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_VIDEO }] },
    contents: [{ role: 'user', parts: [{ text: 'Ide video: ' + (ide || 'satu program kerja yang inspiratif') }] }],
    generationConfig: { temperature: 0.6, maxOutputTokens: 3000, responseMimeType: 'application/json' }
  };
}

const LABEL_AI = 'no recognizable faces, no text, no logos';
// Rapikan jawaban AI; pastikan setiap prompt membawa batasan "tanpa wajah/teks/logo".
function rapikanVideo(raw) {
  let d;
  try {
    const s = String(raw || '').replace(/```(?:json)?/gi, '');
    d = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch { return null; }
  const adegan = arr(d.adegan).slice(0, 6).map((a, i) => {
    let prompt = str(a.prompt_flow);
    if (prompt && !prompt.toLowerCase().includes(LABEL_AI)) prompt = prompt.replace(/[.\s]*$/, '') + '. ' + LABEL_AI + '.';
    return { no: Number(a.no) || i + 1, detik: str(a.detik), prompt, teks_layar: str(a.teks_layar), voiceover: str(a.voiceover) };
  }).filter(a => a.prompt);
  if (!adegan.length) return null;
  return {
    judul: str(d.judul), durasi: Number(d.durasi_detik) || 0, adegan,
    caption: str(d.caption).slice(0, 2000),
    hashtag: list(d.hashtag).map(t => '#' + t.replace(/^#+/, '').replace(/\s+/g, '')).slice(0, 6),
    perlu_dicek: list(d.perlu_dicek)
  };
}

module.exports = { SYSTEM_VIDEO, buatPermintaanVideo, rapikanVideo, buatPermintaanVersi, bacaVersi, SYSTEM, DEFAULT_PERINTAH, buatPermintaan, teksGemini, rapikanLaporan };
