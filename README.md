# DraftPick ML

Aplikasi Android pendamping **draft pick Mobile Legends: Bang Bang**. Setiap kali tim kita atau musuh memilih hero, aplikasi menghitung perkiraan peluang menang dan menyarankan langkah berikutnya.

> Aplikasi ini tidak berafiliasi dengan, didukung, atau dibuat oleh Moonton. "Mobile Legends: Bang Bang" adalah merek dagang pemiliknya.

**Coba versi web:** https://rafli-mus.github.io/demo/draftpick/ · **Unduh APK:** lihat [Releases](../../releases/latest)

## Fitur

- **Peluang menang** tim kita vs musuh, dihitung ulang setiap ada pick, lengkap dengan rinciannya (win rate hero, efek counter, efek sinergi).
- **Rekomendasi pick** berikutnya (bisa difilter per lane) beserta alasannya, misalnya "kuat lawan Johnson +2,7%" atau "sinergi Tigreal".
- **Ban per tim**: 5 ban tim kita dan 5 ban musuh terpisah. Rekomendasi ban dihitung dari pick kita (misalnya pick Layla → ban hero yang meng-counter Layla), plus prediksi hero yang akan di-ban musuh.
- **Panduan giliran draft** format **MPL/turnamen** (Ban 3-3, Pick 1-2-2-1, Ban 2-2, Pick 1-2-1) dan **Ranked Mythic**, dengan saran 3 hero di setiap giliran.
- **Emblem & build** dari build pemain sungguhan (emblem, talent, spell, item inti, win rate, pick rate), plus saran penyesuaian terhadap komposisi musuh yang ditandai sebagai *saran logika*.
- **Hero & counter**: counter tiap hero, hero yang dikalahkannya, teman setim terbaik, build, dan skill resmi berbahasa Indonesia.
- **Tier list** S–D per rank, bisa diurutkan menurut tier, win rate, pick rate, atau ban rate.
- **Update di dalam aplikasi**: perbarui data statistik langsung dari HP, dan cek/pasang versi aplikasi baru.

## Sumber data

Statistik resmi **MLBB Academy** (Moonton) untuk 133 hero di 6 tingkat rank (Epic sampai Mythical Glory), diambil lewat API komunitas [arena.rone.dev](https://arena.rone.dev).

Data hanya dipakai kalau lolos pemeriksaan validitas otomatis: matriks counter dan sinergi lengkap untuk semua pasangan hero, counter konsisten (A vs B = −(B vs A)), sinergi simetris, serta semua talent dan item di build dikenali. Hasilnya bisa dilihat di tab **Info**.

## Cara menghitung

1. Win rate tiap hero di rank yang dipilih (7 hari terakhir).
2. Efek counter: perubahan win rate hero A saat melawan hero B.
3. Efek sinergi: perubahan win rate saat dua hero satu tim.
4. Untuk tiap hero: win rate + efek counter terhadap semua musuh + efek sinergi dengan semua kawan, dirata-rata per tim, lalu dibandingkan dengan rumus **log5**.
5. Koreksi sampel kecil: angka dari hero yang jarang dipakai diberi bobot `pick rate ÷ (pick rate + 0,4%)`.

Persentase menang adalah **estimasi statistik**, bukan jaminan hasil pertandingan.

## Struktur

```
app/              Aplikasi web (HTML/CSS/JS) — dipakai di APK dan versi web
  app.js          Draft, model peluang, hero, tier list, update
  update.js       Penyimpanan IndexedDB + update data dengan pemeriksaan validitas
  data/           Data statistik bawaan (JSON)
android/          Pembungkus Android (Java + WebView) dan skrip build APK
tools/fetch_data.py  Pengambil data lengkap + pemeriksaan validitas
serve-apk.mjs     Server lokal untuk memasang/memperbarui APK dari HP
```

## Menjalankan

```bash
# versi web
cd app && python3 -m http.server 8095        # buka http://localhost:8095

# perbarui data bawaan (±15 menit, dibatasi 4 permintaan/detik)
rm -rf tools/.cache && python3 tools/fetch_data.py

# build APK (butuh JDK, aapt, dx, zipalign, apksigner, android-sdk platform 23)
cd android && ./build.sh                     # -> android/dist/DraftPick-<versi>.apk
```

Kunci penandatangan (`android/release.keystore` + `keystore.properties`) dibuat otomatis saat build pertama dan **tidak** ada di repo ini. Simpan baik-baik: update APK wajib ditandatangani dengan kunci yang sama.
