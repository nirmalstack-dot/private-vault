# PrivateVault — User Installation & Usage Guide

## Installing on Windows

1. Double-click **`PrivateVault-Setup-1.0.0.exe`**.
2. Choose your preferred installation directory (or accept the default user AppData location).
3. Complete the installer wizard; **PrivateVault** creates both a **Desktop shortcut** and a **Start Menu shortcut**, along with a full Windows Uninstaller.
4. Launch **PrivateVault** — no Node.js or external database software is required.

---

## First-Time Vault Setup

1. Enter your **Vault Owner Name** and create a strong **Master Password** (minimum 8 characters; aim for "Strong" or "Military-Grade" on the live strength bar).
2. Click **Create Encrypted Vault**.
3. **Important:** Copy and store the displayed **Recovery Key** (`PVLT-XXXX-...`) offline in a safe place. It is shown only once. Without your Master Password or Recovery Key, encrypted files cannot be decrypted.
4. Check the acknowledgment box and click **Enter PrivateVault**.

---

## Hiding Files (Encrypt & Remove Originals)

1. From **Overview**, **My Vault**, or **Quick Actions**, click **Hide Files** (or drag and drop files/folders onto the Quick Import dropzone).
2. Review the selected items, filter by type, or assign them to a **Collection**.
3. Click **Hide Selected** and confirm the encryption dialog.
4. PrivateVault streams each file through AES-256-GCM encryption, verifies its authentication tag, and commits metadata to SQLite.
5. On the **Post-Encryption Confirmation** screen:
   - Click **Confirm & Remove Original Files** to delete the unencrypted originals from your laptop so the files exist only inside PrivateVault.
   - Or click **Keep Originals (Encrypted Copy Only)** to keep the originals on disk.

---

## Viewing & Organizing Protected Media

- **Photos**: Visual gallery with encrypted thumbnails. Click any photo to open the full-screen viewer with Zoom In/Out (`+`/`-`), Previous/Next arrows, Favorites, and Details.
- **Videos**: Cinema gallery with duration labels and custom playback controls. Videos stream directly in memory over `pv-media://` with seeking support.
- **Documents**: Supports PDF, DOCX, XLSX, and TXT previews decrypted safely in memory.
- **Collections**: Group hidden files into color-coded folders.
- **Privacy Mode**: Click **Privacy** in the top header to blur thumbnails and filenames instantly.
- **Panic Lock**: Press `Ctrl + L` or click **Lock Vault** to immediately wipe the in-memory vault key and lock the screen.

---

## Unhiding / Restoring Files

1. Open **Restore Center** via **Unhide Files** or click the **Restore / Export** icon on any file.
2. Select one or more files (or **Restore All**).
3. Choose **Original Source Location** or pick a **Custom Destination Folder**.
4. Select **Restore & Keep** (leaves encrypted copy in vault) or **Restore & Remove** (removes from vault after verified export).
5. Enter your Master Password to authenticate the export.
6. If a file with the same name already exists at the destination, PrivateVault asks whether to **Auto-Rename** or **Overwrite**.
