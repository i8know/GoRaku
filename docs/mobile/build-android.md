# Panduan Build & Rilis Android GoRaku (Capacitor M1)

Panduan praktis khusus **Windows** untuk menyinkronkan, menjalankan di ponsel Android, membangun **Debug APK**, hingga menandatangani dan membangun **Release AAB** untuk Google Play Store.

---

## 1. Identitas & Lingkungan Baseline Terverifikasi (2026-12-09)

- **Application ID (permanen di Play Store):** `app.goraku.mobile` *(didefinisikan terpusat di `src/core/mobileConfig.ts` dan disinkronkan ke `capacitor.config.ts` & `android/app/build.gradle`; **jangan pernah diubah** setelah terbit di Play Store).*
- **Nama Aplikasi:** `GoRaku`
- **Deep-Link Scheme (M1):** `goraku://auth/callback`
- **Target API & Kebijakan Google Play:** Mulai 31 Agustus 2026, Google Play mewajibkan aplikasi baru dan pembaruan menargetkan **Android 16 (API 36)** atau lebih tinggi. Proyek ini memakai **Capacitor 9** dengan `minSdkVersion = 26` (Android 8.0), `compileSdkVersion = 37`, dan `targetSdkVersion = 37` (Android 17), sehingga memenuhi dan melampaui ketentuan Play Store.
- **Versi Toolchain Terverifikasi pada Mesin Build:**
  - **Node.js:** `v26.13.1` (Capacitor 9 mensyaratkan Node 24+)
  - **npm:** `11.20.0`
  - **JDK:** OpenJDK `25.0.4.1` (Android Studio JBR bawaan di `C:\Program Files\Android\Android Studio\jbr`; Capacitor 9 mensyaratkan JDK 21+)
  - **Gradle:** `9.8.2` (melalui `android/gradlew.bat`)
  - **Android SDK:** `%LOCALAPPDATA%\Android\Sdk` (Platform `android-37.0`, Build-Tools `37.0.0`)

---

## 2. Prasyarat di Windows

1. **Node.js 24+** dan **Git LFS**:
   - Pastikan aset OCR biner (`public/tesseract/*.wasm` dan `*.traineddata.gz`) sudah ditarik asli (bukan pointer 132 byte):
     ```powershell
     git lfs install
     git lfs pull
     ```
2. **Android Studio (2026.1+ / terbaru)** — sudah menyertakan **JBR (JDK 21/25)** dan **Android SDK Manager**:
   - Buka **Android Studio → Settings → Languages & Frameworks → Android SDK**.
   - Pasang **Android SDK Platform 37** (`android-37.0`) dan **Android SDK Build-Tools 37.0.0** serta **Android SDK Platform-Tools** (`adb`).
3. **Environment Variable (PowerShell atau System Environment Variables):**
   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
   $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
   $env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"
   ```
4. **Konfigurasi Supabase Lokal (`.env.local`, TIDAK pernah di-commit):**
   - Pastikan `.env.local` berisi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` (kunci publik `sb_publishable_*` atau `anon`; **jangan pernah** menaruh `service_role` atau `sb_secret_`).
   - Pastikan `APP_BASE_PATH` dan `FIGMA_PUBLIC_URL` **tidak disetel** (build Android wajib memakai base `/`).

---

## 3. Sinkronisasi & Build Debug APK

1. Pasang dependensi & sinkronkan `dist/` ke proyek Android (otomatis memvalidasi base `/` dan aset biner OCR):
   ```powershell
   npm ci
   npm run cap:sync
   ```
2. Bangun **Debug APK** dari PowerShell:
   ```powershell
   Push-Location android
   .\gradlew.bat assembleDebug
   Pop-Location
   ```
3. **Lokasi keluaran Debug APK:**
   `android/app/build/outputs/apk/debug/app-debug.apk`
   *(Terverifikasi lokal: ~36,1 MB termasuk seluruh aset web `dist/` dan model OCR Tesseract `fast` + `best` offline.)*

---

## 4. Menjalankan Langsung di Ponsel Android (USB Debugging)

1. Di ponsel Android: buka **Pengaturan → Tentang ponsel**, ketuk **Nomor build** 7 kali untuk mengaktifkan **Opsi developer**, lalu nyalakan **USB debugging**.
2. Sambungkan ponsel lewat kabel USB dan pilih **Izinkan USB debugging** pada dialog ponsel.
3. Verifikasi perangkat terbaca:
   ```powershell
   adb devices
   ```
4. Pasang Debug APK langsung ke ponsel:
   ```powershell
   adb install -r android\app\build\outputs\apk\debug\app-debug.apk
   ```
   Atau buka folder `android/` di Android Studio (`npx cap open android`), pilih ponsel Anda di toolbar, lalu klik **Run ▶**.

---

## 5. Penandatanganan Rilis (Keystore) & Build AAB untuk Play Store

> **PERINGATAN KRITIS:** Jangan pernah menaruh berkas `*.jks`, `*.keystore`, `keystore.properties`, atau kata sandi di dalam repositori Git (publik). Semua berkas tersebut sudah masuk `.gitignore`.

### A. Membuat Upload Keystore Lokal (Sekali Saja)
Simpan keystore **di luar folder proyek** (mis. `C:\Users\<Nama>\goraku-keys\goraku-upload.jks`) dan buat cadangan terenkripsi di password manager + penyimpanan offline aman:

```powershell
mkdir "$HOME\goraku-keys"
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -v `
  -keystore "$HOME\goraku-keys\goraku-upload.jks" `
  -keyalg RSA -keysize 2048 -validity 10000 `
  -alias goraku-upload
```

> **Sangat disarankan:** Aktifkan **Google Play App Signing** saat pertama kali mengunggah AAB ke Play Console. Dengan Play App Signing, keystore lokal hanya berperan sebagai *upload key* dan dapat direset lewat dukungan Google Play jika suatu saat hilang.

### B. Membuat `android/keystore.properties` Lokal (Gitignored)
Buat berkas `android/keystore.properties` (perhatikan penggunaan slash `/` atau escape `\\` pada path Windows):

```properties
storeFile=C:/Users/<Nama>/goraku-keys/goraku-upload.jks
storePassword=<SANDI_KEYSTORE>
keyAlias=goraku-upload
keyPassword=<SANDI_KEY>
```

`android/app/build.gradle` sudah otomatis membaca `android/keystore.properties` bila berkas tersebut ada, dan menandatangani varian `release` dengan R8/ProGuard aktif (`minifyEnabled true`) serta WebView debugging mati (`FLAG_DEBUGGABLE = false`).

### C. Membangun Android App Bundle (`.aab`) untuk Play Store
```powershell
npm run cap:sync
Push-Location android
.\gradlew.bat bundleRelease
Pop-Location
```
Lokasi keluaran AAB:
`android/app/build/outputs/bundle/release/app-release.aab`

---

## 6. Kebijakan `versionCode` dan `versionName`

Diatur pada `android/app/build.gradle` (`defaultConfig`):
- **`versionCode` (bilangan bulat, naik ketat setiap unggahan Play Console):** mulai dari `1`, naikkan `+1` setiap kali mengunggah rilis baru (internal testing, closed testing, maupun produksi). Play Store menolak unggahan dengan `versionCode` yang sama atau lebih kecil.
- **`versionName` (SemVer yang terbaca pengguna):** mengikuti format `MAJOR.MINOR.PATCH` (mulai dari `"1.0.0"`, selaras dengan `package.json`).
  - `PATCH` (`1.0.1`): perbaikan bug / keamanan kecil.
  - `MINOR` (`1.1.0`): peningkatan fitur / adaptor native baru (mis. Android Keystore / App Links di M2).
  - `MAJOR` (`2.0.0`): perubahan besar.
