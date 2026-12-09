# Panduan Build & Rilis Android GoRaku (Capacitor M1)

> Dokumen kerangka awal (Task 0 M1) — langkah lengkap Windows, signing rilis, dan AAB akan dilengkapi pada Task 5 setelah proyek Android disinkronkan dan diuji.

## 1. Baseline Lingkungan Terverifikasi (2026-12-09)

- **Branch dasar:** `origin/main` @ `6ea466c` (M0 telah digabungkan; `src/platform/` dan `docs/mobile/arsitektur.md` terverifikasi ada).
- **Node.js:** `v26.13.1`
- **npm:** `11.20.0`
- **JDK:** OpenJDK `25.0.4.1` (bundled Android Studio JBR di `C:\Program Files\Android\Android Studio\jbr`)
- **Android SDK lokal:** `%LOCALAPPDATA%\Android\Sdk` (platforms: `android-35`, `android-37.0`; build-tools: `34.0.0`, `35.0.0`, `36.0.0`, `37.0.0`)
- **Gradle:** menggunakan Gradle Wrapper bawaan `android/gradlew` (versi dicatat setelah `npx cap add android`).
- **Identitas aplikasi permanen:**
  - `appId`: `app.goraku.mobile`
  - `appName`: `GoRaku`
  - Skema deep link M1: `goraku://`

## 2. Prasyarat Windows
*(Akan dilengkapi pada Task 5)*

## 3. Sinkronisasi & Build Debug APK
*(Akan dilengkapi pada Task 5)*

## 4. Penandatanganan Rilis (Keystore) & Build AAB
*(Akan dilengkapi pada Task 5)*
