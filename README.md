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

Opsional: `ZERNIO_FACEBOOK_ID`, `ZERNIO_THREADS_ID` (kalau kosong, akun pertama per platform diambil otomatis dari Zernio), `GEMINI_MODEL`, `DASHBOARD_URL`.

3. **Redeploy** setelah mengisi env.

Akun saat ini: Threads **solovseveryone** dan Halaman Facebook **Gibran For 2029**.
