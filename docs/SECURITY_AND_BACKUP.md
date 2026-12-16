# PrivateVault — Security Architecture & Backup Guide

## Cryptographic Design

1. **Master Key Derivation (`scrypt` + HKDF)**
   - Master passwords are never stored in plaintext or reversible form.
   - Unlocking derives a 256-bit secret via `crypto.scrypt` (`N=32768, r=8, p=1`) with a unique 256-bit random salt.
   - HKDF-SHA256 splits the derived secret into two independent keys:
     - **Key-Encryption-Key (KEK)** used only to wrap/unwrap the 256-bit random **Vault Key** (`AES-256-GCM`).
     - **Verifier** compared in constant time (`crypto.timingSafeEqual`) during authentication.
2. **Streaming Chunked AES-256-GCM File Encryption (`PVLT` v2)**
   - Every file is assigned a unique UUID and a unique 96-bit random `baseIV`.
   - Files are encrypted in 1 MiB streaming chunks so multi-gigabyte videos never exhaust RAM.
   - Each chunk `i` uses `chunkIV = baseIV XOR chunkIndex` and Additional Authenticated Data (`fileId:chunkIndex:plainLength`), producing a 16-byte GCM authentication tag per chunk.
   - Any 1-bit modification, truncation, or chunk reordering causes immediate GCM authentication failure before plaintext is yielded.
   - Full-file SHA-256 checksums are computed during encryption and verified on restoration.
3. **Zero-Disk-Leakage Playback & Previews**
   - Media previews and `<video>` seeking are served by the `pv-media://` protocol in the Electron Main process, decrypting only requested HTTP `206` byte ranges in memory.
   - No decrypted files are ever written to public folders.
4. **Crash Recovery Transaction Journal**
   - Every `HIDE`, `RESTORE`, and `SOURCE_REMOVE` operation records state transitions in SQLite `transaction_journal`.
   - On unlock after an unexpected crash, incomplete `.tmp` encrypted/decrypted files are wiped, interrupted `HIDE` operations preserve the original source file, and interrupted `RESTORE` operations preserve the encrypted vault file.
5. **Electron Process Hardening**
   - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
   - Strict preload `contextBridge` allowlist; renderer cannot access arbitrary filesystem paths or Node APIs.
   - In-memory `vaultKey` buffers are zeroized (`buf.fill(0)`) on manual lock, auto-lock, panic lock (`Ctrl+L`), and quit.

---

## Encrypted Backup & Disaster Recovery

1. **Creating a Backup**
   - Go to **Settings -> Encrypted Backup & Restore**.
   - Enter a strong **Backup Password** (independent of or matching your master password).
   - Click **Export Backup** to save a `.pvbackup` file.
   - The `.pvbackup` file archives all `.pvlt` encrypted blobs, `.pvthumb` thumbnails, folders, and SQLite metadata inside a ZIP payload encrypted end-to-end with `scrypt` + `AES-256-GCM`.
2. **Restoring a Backup**
   - Go to **Settings -> Encrypted Backup & Restore -> Restore**.
   - Enter the backup password and select your `.pvbackup` file.
3. **Best Practices**
   - Keep a copy of your `.pvbackup` file on an external drive or private cloud storage.
   - Store your one-time **Recovery Key** (`PVLT-XXXX-...`) in a secure offline location.
