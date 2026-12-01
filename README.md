# Kantor Relawan Digital — Gibran For 2029

Dashboard dan otomasi konten untuk **halaman pendukung (relawan/member)** "Gibran For 2029". Ini **bukan akun resmi** Gibran Rakabuming Raka, pemerintah, maupun partai.

Berjalan sepenuhnya di **Vercel** (paket Hobby): Gemini untuk menyusun draf, Zernio untuk menjadwalkan ke Facebook dan Threads, Fonnte untuk laporan WhatsApp.

```
Browser ──(login, cookie HttpOnly)──▶ Vercel /api ──▶ Gemini (draf) · Zernio (Facebook & Threads) · Fonnte (WhatsApp)
```

## Tim (divisi)
| Ruangan | Tugas |
|---|---|
| **Riset & Cek Fakta** | Ringkasan isu, poin program, rekam jejak + sumber, dan daftar **"Wajib dicek sebelum posting"** |
| **Content** | Rencana konten (Carousel, Foto, Video pendek, Utas) dengan hook, skrip/slide, dan CTA |
| **Sosmed** | Caption Facebook, teks Threads, dan **utas Threads** bersambung, lalu dijadwalkan lewat Zernio |
| **Ruang Koordinator** | Memberi perintah dan menyetujui sebelum terposting |
| **Arsip Konten** | Jumlah postingan yang sudah terjadwal |

## Pengaman konten politik
- AI diinstruksikan menulis sebagai relawan, tidak pernah sebagai Gibran atau juru bicaranya.
- Tidak mengarang kutipan, angka, atau peristiwa. Rekam jejak wajib disertai sumber, dan klaim yang belum pasti masuk daftar "Wajib dicek".
- Tidak menyerang lawan politik, tidak SARA, tidak hoaks, dan tidak membuat ajakan mencoblos atau materi yang menyerupai kampanye resmi.
- **Tidak ada auto-post**: penjadwalan hanya bisa dilakukan setelah Koordinator mencentang konfirmasi cek fakta (diperiksa juga di server).
- Tidak ada pembuatan foto AI. Foto yang dipakai hanya foto milik sendiri atau relawan yang diunggah.
- Pastikan bio Halaman Facebook dan profil Threads menyebut **"halaman pendukung, bukan akun resmi"**.

## Isi repo
| File | Fungsi |
|---|---|
| `index.html`, `assets/` | Dashboard |
| `api/login.js`, `api/logout.js`, `api/session.js` | Login Koordinator, sesi 12 jam |
| `api/marketing.js` + `lib/marketing.js` | Tim Relawan Digital (Gemini) dan laporan WA |
| `api/publish.js` + `lib/jadwal.js` | Jadwal ke Facebook dan Threads (satu postingan atau utas `threadItems`) lewat Zernio |
| `api/upload.js` | Unggah foto sendiri ke penyimpanan Zernio |
| `api/telegram.js` + `lib/telegram.js` | Bot Telegram Koordinator: `/draf`, `/tulis`, `/jadwal` + tombol konfirmasi cek fakta |
| `lib/util.js` | Helper Gemini, Fonnte, Zernio (akun diambil otomatis dari `/v1/accounts`) |
| `tests/` | Tes otomatis: `npm test` |

## Pemasangan di Vercel
1. Vercel → **Add New → Project** → impor repo `Kantor-Gibran2029` → Deploy (Framework: Other).
2. **Settings → Environment Variables** (centang Production):

| Nama | Isi |
|---|---|
| `DASHBOARD_PASSWORD` | Kata sandi Koordinator, minimal 12 karakter (berbeda dari Kantor Soraya) |
| `SESSION_SECRET` | String acak minimal 32 karakter (`openssl rand -hex 32`) |
| `GEMINI_API_KEY` | API key Gemini |
| `ZERNIO_API_KEY` | API key dari **akun Zernio relawan** (bukan akun Soraya) |
| `FONNTE_TOKEN` | Token Fonnte (opsional, untuk laporan WA) |
| `WA_MANAGER` | Nomor WA Koordinator format 62 (opsional) |

Bot Telegram (opsional): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (acak, beda dari kantor lain), `TELEGRAM_ALLOWED_CHAT_IDS` (ID chat Koordinator, pisahkan koma).

Opsional: `ZERNIO_FACEBOOK_ID`, `ZERNIO_THREADS_ID` (kalau kosong, akun pertama per platform diambil otomatis dari Zernio), `GEMINI_MODEL`, `DASHBOARD_URL`.

3. **Redeploy** setelah mengisi env.

Akun saat ini: Threads **solovseveryone** dan Halaman Facebook **Gibran For 2029**.

## Bot Telegram
1. Isi tiga env Telegram di atas, lalu **Redeploy**.
2. Pasang webhook sekali dengan membuka URL ini di browser (ganti `<TOKEN>` dan `<SECRET>`):
   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://kantor-gibran2029.vercel.app/api/telegram&secret_token=<SECRET>&allowed_updates=["message","callback_query"]`
3. Kirim `/start` ke bot. Kalau chat belum diizinkan, bot membalas ID chat; masukkan ke `TELEGRAM_ALLOWED_CHAT_IDS` lalu Redeploy.

Cara pakai:
- `/draf <perintah>`: Tim Relawan Digital membuat draf + daftar "Wajib dicek".
- `/tulis <teks>`: pakai teks sendiri sebagai draf.
- **Balas** pesan draf dengan `/jadwal 2026-12-02 19:00` (atau `besok 19:00`, tambahkan `fb` / `threads` untuk satu platform).
- Tekan **"Sudah cek fakta — Jadwalkan"** di pesan konfirmasi. Tanpa tombol ini tidak ada yang terjadwal. Setelah itu tombol 📅 di draf terkunci (🔒) supaya draf yang sama tidak terjadwal dua kali.
- **Banyak akun:** kalau Zernio punya lebih dari satu akun Facebook/Threads, bot menampilkan **PILIH AKUN** (centang ✅/⬜). Akun pertama per platform memakai draf asli, akun lain mendapat versi yang disesuaikan dengan nama/fokus halamannya (tanpa fakta baru). Setiap versi punya pesan konfirmasi sendiri dan wajib dicek sebelum ✅. Semua halaman harus halaman pendukung yang nyata dan berlabel "bukan akun resmi".
- `/utas <teks>`: utas Threads bersambung (2–10 bagian, pisahkan dengan baris kosong; nomor 1/N ditambahkan otomatis). Tekan 📅 Jadwalkan, ketik waktu, lalu konfirmasi ✅. Draf dari `/draf` juga dikirim versi utasnya bila ada.
- **Foto**: tekan 🖼 Tambah foto di bawah draf lalu balas dengan foto, atau kirim foto dengan caption `/tulis <teks>` / `/utas <teks>`. Foto diunggah ke Zernio dan dilampirkan ke Facebook/Threads (pada utas: di bagian pertama).
- `/video <ide>`: rencana video pendek + **prompt Google Flow per adegan** (dibuat manual di Flow), teks layar, voiceover, dan caption. Visual tanpa wajah orang nyata (terutama tokoh politik); unggahan wajib berlabel "Dibuat dengan AI".
- `/antrean`: daftar postingan terjadwal yang belum tayang dari Zernio, dengan tanda ⚠️ DOBEL untuk isi yang sama di platform yang sama.
