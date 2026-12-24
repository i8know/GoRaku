# GoRaku (語楽) Design System Direction

Dial: ENERGY 2 / RHYTHM 2 / MOTION 1

## Identity & Mood

GoRaku adalah ruang belajar imersi bahasa Jepang berbahasa Indonesia dengan estetika **Aizome (藍染)**, tradisi pencelupan kain indigo Jepang yang memadukan ketenangan kertas *Washi* terang, kedalaman warna indigo bertingkat, dan satu aksen cap merah *Shu* (朱) yang hemat.

- **Nama merek:** GoRaku (語楽) dengan cap segel `語`.
- **Karakter visual:** Editorial Jepang modern, tenang, fokus pada bacaan dan retensi jangka panjang, tanpa dekorasi trendi yang mengalihkan fokus dari teks kanji/kana.
- **Motif identitas:**
  - Skala celupan indigo (`dye-0` sampai `dye-4`) yang memetakan tingkat penguasaan kartu dan jenjang JLPT N5 sampai N1.
  - Tekstur kertas *Washi* halus pada latar desktop (`>= 720px`) dan pola gelombang *Seigaiha* transparan hanya di permukaan gelap hero/pita.
  - Cap *Hanko* merah (`済`) hanya muncul saat suatu target benar-benar tuntas.

## Color Palette

Palet aktif dibatasi pada 3 kelompok warna inti indigo + netral kertas dan 1 aksen merah *Shu* (R-29).

| Token | Nilai | Peran | Kontras Terukur |
|---|---|---|---|
| `--kon` | `#12284A` | Indigo terdalam: sidebar, judul utama, tombol sekunder gelap | 14.65:1+ (teks terang di atas `--kon`) |
| `--ai-tua` | `#17406A` | Indigo tua: hover gelap, gradasi bokashi | 7.00:1 (`--mizu` di atas `--ai-tua`) |
| `--ai` | `#1F5C85` | Indigo aktif: tautan, fokus keyboard, indikator aktif | 6.85:1 di atas `--panel`, 7.17:1 teks putih |
| `--mizu` | `#BCD6E2` | Biru air: teks sekunder dan garis halus di atas permukaan gelap | 9.70:1 di atas `--kon` |
| `--mizu-soft` | `#DCE8F0` | Biru air pucat: latar status tenang dan highlight halus | - |
| `--tsuki` | `#EDF2F5` | Latar kanvas kertas utama | - |
| `--panel` | `#F8FAFB` | Permukaan kartu, panel, dan formulir | - |
| `--garis` | `#C5D3DB` | Garis pemisah struktural halus (non-kontrol) | Dekoratif/divider saja |
| `--garis-kontrol` | `#708699` | Batas kontrol interaktif (input, select, checkbox, tombol garis) | 3.61:1 vs `--panel`, 3.35:1 vs `--tsuki` (WCAG 1.4.11 PASS) |
| `--tinta` | `#14202B` | Teks isi utama | 15.78:1 vs `--panel`, 14.65:1 vs `--tsuki` |
| `--tinta-2` | `#44566A` | Teks sekunder | 7.20:1 vs `--panel`, 6.69:1 vs `--tsuki` |
| `--teks-redup` | `#5A6C80` | Keterangan kecil / metadata | 5.15:1 vs `--panel`, 4.78:1 vs `--tsuki` |
| `--shu` | `#B93C22` | Aksen tunggal (cap merek, maks 1 CTA utama per layar, cap `済`) | 5.63:1 teks putih, 5.37:1 vs `--panel` |
| `--ok` | `#2A6F5B` | Status aktif/selesai tenang (kamus aktif, sinkronisasi) | 5.96:1 teks putih, 5.69:1 vs `--panel` |

### Skala Celupan (`dye-0` sampai `dye-4`)
- `--celup-0`: `#D9E8EF` (teks `--kon`, 11.72:1)
- `--celup-1`: `#93BBD0` (teks `--kon`, 7.18:1)
- `--celup-2`: `#3C7AA3` (teks `#FFFFFF`, 4.66:1)
- `--celup-3`: `#1F5C85` (teks `#FFFFFF`, 7.17:1)
- `--celup-4`: `#12284A` (teks `#FFFFFF`, 14.65:1+)

### Disiplin Aksen `--shu`
Maksimal 3 elemen terlihat memakai `--shu` per rute: 1 cap merek `語`, paling banyak 1 CTA puncak belajar (`Mulai sesi review` / `Belajar sekarang`) atau aksi destruktif/galat, dan paling banyak 1 cap *Hanko* penyelesaian (`済`). Tombol kirim formulir rutin dan konfirmasi standar memakai indigo (`.btn-kon`: `--kon` pada mode terang, `--ai` pada mode gelap) agar aksen merah tetap fokus dan tidak melelahkan.

### Mode Gelap: Sumi-Ai (墨藍)
Diaktifkan melalui atribut `:root[data-theme="dark"]` dengan toggle di topbar dan `/settings`:
- Kanvas `--tsuki`: `#0B1320`, permukaan kartu `--panel`: `#122033`, batas halus `--garis`: `#243852`.
- Batas kontrol `--garis-kontrol`: `#647E9C` (`3.91:1` vs `--panel`, `4.44:1` vs `--tsuki`, lolos WCAG 1.4.11).
- Teks utama `--tinta`: `#EDF3F8` (`14.67:1` vs `--panel`), teks sekunder `--tinta-2`: `#B7C9DA` (`9.67:1`), teks redup `--teks-redup`: `#93ABC2` (`6.91:1`).
- Tautan & aksen teks `--ai-teks`: `#7CC0E8` (`8.25:1` vs `--panel`), isi tombol `--ai`: `#236796` (`6.08:1` teks putih), aksen `--shu`: `#C8462B` (`4.81:1` teks putih), peringatan teks `--shu-teks`: `#F28B74` (`6.81:1`), status lulus teks `--ok-teks`: `#63C7A6` (`8.01:1`).

## Typography

- `--font-serif`: `"Shippori Mincho", "Noto Serif JP", serif` untuk judul editorial, teks bacaan Jepang, kanji ubin, dan angka kunci.
- `--font-sans`: `"Zen Kaku Gothic New", system-ui, -apple-system, sans-serif` untuk antarmuka berbahasa Indonesia, label, dan kontrol.
- Angka statistik memakai `font-variant-numeric: tabular-nums`.
- Ukuran skala dasar: `12px`, `14px`, `16px`, `18px`, `24px`, `32px`, `48px`, `56px`. Hindari teks UI di bawah `12px` pada perangkat seluler.

## Spacing, Radius & Motion

- **Jarak:** kelipatan `4px`/`8px` (`--sp-1` hingga `--sp-16`).
- **Radius:** `--r-sm` (`4px`), `--r-box` (`6px`), `--r-pill` (`9999px`) untuk CTA utama dan pil navigasi.
- **Gerakan (`MOTION 1`):** transisi cepat dan terukur untuk hover, focus, bukaan modal, dan cap *Hanko* sekali masuk. Seluruh animasi menghormati `prefers-reduced-motion: reduce`; tanpa animasi loop tak berujung pada indikator statis.

## Data Honesty & States

- Seluruh statistik, streak, heatmap, dan grafik di halaman Progres maupun Sidebar harus bersumber dari data nyata pengguna (`reviewLogs`, `srsCards`, `activity`, `books`).
- Data pratinjau atau contoh bawaan harus ditandai jujur sebagai contoh, tidak pernah menyamar sebagai koleksi atau capaian pengguna.
- Setiap tampilan data wajib memiliki keadaan kosong (empty), memuat (loading), dan galat (error) yang menjelaskan penyebab dan satu aksi berikutnya.
