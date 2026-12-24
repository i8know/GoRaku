import { Link } from "react-router-dom";
import { CURRENT_CONSENT_VERSION } from "../lib/supabase";
import { useAuthStore } from "../store/useAuthStore";
import { BrandMark } from "../ui";

export default function PrivacyPolicyPage() {
  const signedIn = useAuthStore((s) => s.status === "signedIn");

  return (
    <main className="min-h-dvh bg-[var(--tsuki)] text-[var(--tinta)] px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-3xl rounded-2xl border border-[var(--garis)] bg-[var(--panel)] p-6 sm:p-10 shadow-sm">
        <div className="mb-5 flex items-center justify-between gap-3">
          <Link
            to={signedIn ? "/beranda" : "/"}
            className="inline-flex items-center gap-2.5 text-[var(--tinta)] no-underline hover:opacity-90"
          >
            <BrandMark size={28} />
            <span className="font-bold text-sm tracking-tight">
              GoRaku <span className="font-normal text-[var(--teks-redup)]">語楽</span>
            </span>
          </Link>
        </div>

        <div
          role="note"
          className="mb-6 rounded-xl border border-[color-mix(in_srgb,var(--shu)_35%,transparent)] bg-[color-mix(in_srgb,var(--shu)_10%,transparent)] px-4 py-3 text-sm text-[var(--tinta)]"
        >
          <strong>Draf (perlu ditinjau).</strong> Dokumen ini merupakan rancangan kebijakan
          privasi untuk sistem akun, sinkronisasi data belajar, dan sinkronisasi media kartu
          opsional GoRaku (Tahap B3) serta wajib ditinjau oleh pengelola sebelum peluncuran penuh.
          Versi persetujuan: <code>{CURRENT_CONSENT_VERSION}</code>.
        </div>

        <header className="mb-8 border-b border-[var(--garis)] pb-5">
          <p className="eyebrow">DOKUMEN PRIVASI GORAKU</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">
            Kebijakan Privasi
          </h1>
          <p className="mt-2 text-sm text-[var(--tinta-2)]">
            Transparansi penyimpanan lokal dan sinkronisasi lintas perangkat atas data akun,
            progres belajar, serta media kartu opsional di GoRaku.
          </p>
        </header>

        <div className="grid gap-6 text-sm leading-relaxed text-[var(--tinta-2)]">
          <section>
            <h2 className="text-base font-bold text-[var(--tinta)] mb-2">
              1. Data yang disinkronkan ke server Supabase (Tahap B2 &amp; B3)
            </h2>
            <p>
              GoRaku bekerja secara <em>local-first</em>: data belajar Anda tetap disimpan di
              peramban agar dapat digunakan secara instan dan luring (<em>offline</em>). Setelah
              Anda menyetujui versi kebijakan ini, data berikut disinkronkan ke basis data
              Supabase yang dilindungi <em>Row Level Security</em> per akun:
            </p>
            <ul className="list-disc pl-5 mt-2 grid gap-1">
              <li>
                <strong>Profil akun (<code>profiles</code>):</strong> alamat email autentikasi, ID
                pengguna, nama tampilan (<code>display_name</code>), target JLPT (
                <code>jlpt_level</code>), waktu persetujuan (<code>consented_at</code>), dan versi
                persetujuan (<code>consent_version</code>).
              </li>
              <li>
                <strong>Pengaturan &amp; batas deck (<code>user_settings</code>):</strong> preferensi
                belajar harian, retensi FSRS, tampilan kartu, pengingat, serta batas per deck.
              </li>
              <li>
                <strong>Deck &amp; isi teks kartu (<code>decks</code>, <code>cards</code>):</strong>{" "}
                judul, hierarki sub-deck, metadata deck, serta isi teks kartu (kata, bacaan, arti,
                kalimat, terjemahan, tag, dan nama referensi media).
              </li>
              <li>
                <strong>Jadwal FSRS, riwayat ulasan &amp; counter harian</strong> (
                <code>srs_cards</code>, <code>review_logs</code>, <code>daily_counters</code>):
                status stabilitas/kesulitan FSRS, catatan ulasan per kartu beserta ID perangkat acak
                (<code>device_id</code>), dan hitungan kartu baru/ulasan harian.
              </li>
              <li>
                <strong>Berkas media kartu (opsional / <em>opt-in</em>, Tahap B3):</strong>{" "}
                nonaktif secara bawaan. Hanya apabila Anda secara sadar mengaktifkan sakelar{" "}
                <em>Sinkronkan media kartu</em> di Pengaturan setelah menyetujui versi kebijakan
                ini, audio pelafalan dan gambar raster kartu (termasuk potongan gelembung manga pada
                kartu) akan divalidasi dengan <em>magic bytes</em> (berkas SVG dan skrip ditolak),
                diubah ukurannya bila melebihi 1024 px, lalu diunggah ke bucket privat{" "}
                <code>card-media</code> dengan jalur beralamat hash konten (
                <code>&lt;user_id&gt;/&lt;sha256&gt;</code> tanpa nama berkas asli) beserta metadata
                pemetaan di <code>media_objects</code> dan <code>deck_media</code>. Kuota bawaan
                adalah <strong>50 MB per akun</strong> (maks. 3 MB/audio, 1,5 MB/gambar). Objek
                yang tidak lagi dirujuk oleh kartu mana pun dibersihkan melalui{" "}
                <em>garbage collection</em> berkala atau tombol <em>Bersihkan penyimpanan</em>.
              </li>
            </ul>
            <p className="mt-2">
              Pengunggahan data belajar maupun media kartu tidak akan dimulai sebelum Anda
              menyetujui versi kebijakan terbaru ini. Anda dapat menjeda sinkronisasi atau
              mematikan sinkronisasi media kartu kapan saja melalui menu Pengaturan.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-[var(--tinta)] mb-2">
              2. Data yang tetap tersimpan hanya di perangkat ini (tidak disinkronkan)
            </h2>
            <p>
              Data berikut tetap terisolasi per akun hanya di penyimpanan peramban perangkat ini (
              <code>localStorage</code> dan <code>IndexedDB</code>) dan{" "}
              <strong>tidak diunggah ke server</strong>:
            </p>
            <ul className="list-disc pl-5 mt-2 grid gap-1">
              <li>
                <strong>Buku, novel &amp; manga:</strong> seluruh berkas EPUB/TXT/CBZ, halaman
                manga, dan cache OCR (impor ulang berkasnya jika Anda berpindah ke perangkat baru).
              </li>
              <li>
                <strong>Kamus Yomitan:</strong> seluruh paket kamus yang Anda impor.
              </li>
              <li>
                <strong>Berkas media kartu saat opsi media nonaktif:</strong> apabila Anda tidak
                menyalakan sinkronisasi media kartu, audio dan gambar kartu tetap lokal saja dan
                kartu di perangkat lain tetap tampil normal dengan pemberitahuan media lokal serta
                cadangan suara sistem (TTS).
              </li>
              <li>
                <strong>Data lokal lainnya:</strong> antrean Sentence Mining (<code>minedQueue</code>
                ), daftar pustaka lokal (<code>libraryItems</code>), paket soal &amp; sesi ujian
                JLPT.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-bold text-[var(--tinta)] mb-2">
              3. Layanan Pihak Ketiga Perlindungan Anti-Bot (Opsional: Cloudflare Turnstile)
            </h2>
            <p>
              Untuk mencegah penyalahgunaan pendaftaran akun, masuk berulang, dan permintaan atur
              ulang sandi secara otomatis, GoRaku dapat mengaktifkan{" "}
              <strong>Cloudflare Turnstile</strong> hanya pada halaman autentikasi (
              <code>/login</code>) apabila fitur tersebut dinyalakan oleh pengelola. Saat aktif,
              peramban memuat skrip dari <code>challenges.cloudflare.com</code> untuk memverifikasi
              bahwa permintaan berasal dari pengguna manusia (mengevaluasi sinyal teknis peramban
              dan alamat IP sesuai kebijakan privasi Cloudflare) lalu mengirimkan token verifikasi
              ke Supabase Auth. Skrip ini <strong>tidak pernah dimuat</strong> pada halaman
              beranda publik maupun layar belajar, dan tidak berjalan sama sekali ketika fitur
              anti-bot tidak diaktifkan.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-[var(--tinta)] mb-2">
              4. Pengelola &amp; Kontak Privasi
            </h2>
            <p>
              Pengelola layanan: <strong>Royharto Bonifasius Manullang</strong>
              <br />
              Email kontak privasi / permintaan data: <strong>agnesmanalu123@gmail.com</strong>
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-[var(--tinta)] mb-2">
              5. Hak Anda atas Data (Ekspor, Hapus Media Server &amp; Penghapusan Akun)
            </h2>
            <ul className="list-disc pl-5 grid gap-1.5">
              <li>
                <strong>Ekspor data:</strong> Anda dapat mengunduh profil, pengaturan, deck,
                kartu, pemetaan media kartu (nama, ukuran, hash SHA-256, tipe MIME), progres SRS,
                serta metadata buku &amp; kamus dalam format JSON kapan saja melalui halaman Profil.
              </li>
              <li>
                <strong>Hapus media saya dari server:</strong> Melalui menu{" "}
                <strong>Pengaturan → Penyimpanan media</strong>, Anda dapat menghapus seluruh objek
                media akun Anda dari bucket privat <code>card-media</code> dan metadata server kapan
                saja tanpa menghapus salinan media lokal di perangkat ini.
              </li>
              <li>
                <strong>Hapus akun permanen:</strong> Melalui menu Profil, Anda dapat menghapus
                akun Supabase. Server akan menghapus terlebih dahulu seluruh berkas media Anda di
                bucket Storage <code>card-media</code>, kemudian menghapus <code>auth.users</code>{" "}
                dan seluruh baris basis data terhubung via CASCADE, sekaligus membersihkan seluruh
                penyimpanan lokal akun tersebut di peramban ini.
              </li>
            </ul>
          </section>
        </div>

        <footer className="mt-8 pt-5 border-t border-[var(--garis)] flex flex-wrap gap-4 items-center justify-between text-xs font-semibold">
          <div className="flex flex-wrap gap-4">
            <Link to={signedIn ? "/settings" : "/login"} className="text-[var(--ai-teks)] hover:underline">
              ← {signedIn ? "Kembali ke Pengaturan" : "Kembali ke Masuk / Daftar"}
            </Link>
            <Link to="/" className="text-[var(--tinta-2)] hover:text-[var(--ai-teks)] hover:underline">
              Beranda Publik
            </Link>
          </div>
          <Link to="/syarat" className="text-[var(--ai-teks)] hover:underline">
            Baca Syarat Penggunaan →
          </Link>
        </footer>
      </div>
    </main>
  );
}
