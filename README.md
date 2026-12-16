# PrivateVault — Secure Encrypted Media & Document Desktop Vault

**PrivateVault** is a production Windows desktop application built with **Electron.js**, **React.js**, **Vite**, **Tailwind CSS**, **Framer Motion**, **SQLite**, and **Node.js `crypto` (AES-256-GCM + scrypt)** to encrypt, hide, preview, and restore personal photos, videos, and documents locally.

---

## Key Features

- **Zero-Knowledge Master Password & Recovery Key**
  - Key derivation via `scrypt` (`N=32768, r=8, p=1`) with unique 256-bit random salt and HKDF key separation (wrapping key vs. verifier).
  - Random 256-bit vault encryption key wrapped with AES-256-GCM; plaintext passwords are never stored.
  - One-time Recovery Key (`PVLT-XXXX-...`) generated at setup to reset forgotten master passwords without losing vault data.
  - Password change re-wraps the vault key under a fresh salt in constant time.
- **Complete Hide & Unhide Transaction Engine**
  - **Hide Center**: Drag & drop or browse files/folders -> streaming AES-256-GCM encryption -> GCM tag verification -> atomic vault commit -> explicit user confirmation before removing original source files -> crash recovery journal.
  - **Restore / Unhide Center**: Password-authenticated export -> streaming GCM tag + SHA-256 checksum verification -> filename conflict detection -> atomic placement -> Restore & Keep or Restore & Remove.
- **Streaming AES-256-GCM Media Playback & Previews**
  - 1 MiB chunked authenticated encryption (`PVLT` v2 format) prevents out-of-memory errors on multi-GB MP4/MKV/MOV/AVI/WEBM videos.
  - Custom `pv-media://` protocol with HTTP `206 Partial Content` range decryption streams video directly into `<video>` in memory without writing decrypted media to public folders.
  - Built-in viewers for Images (zoom, fullscreen, prev/next), Videos (custom cinema player, frame thumbnail & duration capture), PDF, DOCX, XLSX, and TXT.
- **Obsidian Vault UI & Security Controls**
  - Auto-lock after configurable inactivity, `Ctrl+L` Panic Lock, Privacy Mode thumbnail/title blur, Smart Collections, Favorites, Trash & Permanent Erase, and `.pvbackup` encrypted archive backups.

---

## Installation & Run Commands

### 1. Install Dependencies
```bash
npm install
```

### 2. Run in Development Mode
```bash
npm run dev
```

### 3. Run Automated Security & Engine Test Suite
```bash
npm test
```

### 4. Build Frontend Production Bundle
```bash
npm run build
```

### 5. Build Windows EXE & NSIS Installer
```bash
npm run dist
```
Outputs are generated in `release/`:
- `release/PrivateVault-Setup-1.0.0.exe` (Windows NSIS installer with custom directory selection, Desktop & Start Menu shortcuts, and uninstaller)
- `release/win-unpacked/PrivateVault.exe` (Standalone portable executable; requires no Node.js installation)

---

## Project Structure

```text
privatevault/
  electron/
    main.js
    preload.js
    ipc/
      auth.ipc.js
      files.ipc.js
      folders.ipc.js
      settings.ipc.js
    services/
      encryption.service.js
      database.service.js
      vault.service.js
      file.service.js
      backup.service.js
      thumbnail.service.js
  src/
    components/
    context/
    layouts/
    pages/
      Authentication/
      Dashboard/
      Folders/
      Settings/
    services/
    utils/
    App.jsx
    main.jsx
  database/
    migrations/
      001_initial.sql
  resources/
    icons/
  tests/
    run-all-tests.js
```
