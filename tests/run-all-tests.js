const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const DatabaseService = require('../electron/services/database.service');
const VaultService = require('../electron/services/vault.service');
const ThumbnailService = require('../electron/services/thumbnail.service');
const { FileService } = require('../electron/services/file.service');
const BackupService = require('../electron/services/backup.service');
const encryption = require('../electron/services/encryption.service');

async function runTests() {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'pv-test-'));
  const vaultDir = path.join(tmpRoot, 'vault');
  const tempDir = path.join(tmpRoot, 'temp');
  const dbPath = path.join(tmpRoot, 'db', 'test.db');
  const srcDir = path.join(tmpRoot, 'laptop-files');
  const restoreOtherDir = path.join(tmpRoot, 'restored-elsewhere');
  const migrationsDir = path.resolve(__dirname, '../database/migrations');

  await fsp.mkdir(srcDir, { recursive: true });
  await fsp.mkdir(restoreOtherDir, { recursive: true });

  const dbService = new DatabaseService(dbPath, migrationsDir).init();
  const vaultService = new VaultService({ dbService, vaultDir, tempDir });
  await vaultService.init();
  const thumbnailService = new ThumbnailService({ thumbsDir: vaultService.thumbsDir, nativeImage: null });
  const fileService = new FileService({ dbService, vaultService, thumbnailService });
  const backupService = new BackupService({ dbService, vaultService });

  let passed = 0;
  async function test(name, fn) {
    process.stdout.write(`  [RUN] ${name}... `);
    await fn();
    passed++;
    console.log('PASS');
  }

  try {
    console.log('\nPrivateVault Automated Security & Engine Test Suite\n');

    let savedRecoveryKey = '';
    const masterPwd = 'Obsidian#Vault!2026';

    await test('1. Auth setup, zero plaintext password in SQLite, wrong password rejection', async () => {
      // Verify default 25 GB vault quota
      assert.equal(dbService.getSetting('vault_storage_quota_bytes'), String(25 * 1024 * 1024 * 1024));

      // Verify legacy 5 GB default upgrades to 25 GB cleanly
      dbService.setSetting('vault_storage_quota_bytes', String(5 * 1024 * 1024 * 1024));
      dbService.seedDefaults();
      assert.equal(dbService.getSetting('vault_storage_quota_bytes'), String(25 * 1024 * 1024 * 1024));

      // Verify user password setup
      const setup = await vaultService.setupVault(masterPwd, 'Security Tester');
      assert.equal(setup.ok, true);
      assert.ok(setup.recoveryKey.startsWith('PVLT-'));
      savedRecoveryKey = setup.recoveryKey;

      const userRow = dbService.getUser();
      assert.ok(userRow);
      assert.ok(!JSON.stringify(userRow).includes(masterPwd), 'Plaintext password must never exist in SQLite');

      await vaultService.lockVault('manual');
      assert.equal(vaultService.isUnlocked(), false);

      const badUnlock = await vaultService.unlockVault('WrongPassword123!');
      assert.equal(badUnlock.ok, false);
      assert.equal(vaultService.isUnlocked(), false);

      const goodUnlock = await vaultService.unlockVault(masterPwd);
      assert.equal(goodUnlock.ok, true);
      assert.equal(vaultService.isUnlocked(), true);
    });

    // Helper to create test files
    const jpgBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(64 * 1024)]);
    const jpgPath = path.join(srcDir, 'vacation.jpg');
    await fsp.writeFile(jpgPath, jpgBytes);
    let hiddenJpgId = '';

    await test('2. Hide one JPG (encrypt + verify + confirm remove original)', async () => {
      const staged = await fileService.encryptAndStageFile(jpgPath, { keepOriginal: false });
      assert.equal(staged.status, 'SOURCE_REMOVAL_PENDING');
      assert.equal(fs.existsSync(jpgPath), true, 'Original must exist before explicit confirmation');
      assert.equal(fs.existsSync(staged.encrypted_path), true);

      const encBytes = await fsp.readFile(staged.encrypted_path);
      assert.equal(encBytes.subarray(0, 4).toString('ascii'), 'PVLT');
      assert.ok(!encBytes.includes(jpgBytes.subarray(100, 200)), 'Encrypted output must not leak plaintext');

      const remRes = await fileService.confirmRemoveOriginalSource([staged.id]);
      assert.equal(remRes[0].ok, true);
      assert.equal(fs.existsSync(jpgPath), false, 'Original should be removed after confirmation');
      const updated = dbService.getFileById(staged.id);
      assert.equal(updated.status, 'HIDDEN');
      assert.equal(updated.source_removed, 1);
      hiddenJpgId = staged.id;
    });

    await test('3. Unhide one JPG & verify byte-for-byte SHA-256 integrity', async () => {
      const res = await fileService.restoreFile(hiddenJpgId, {
        destinationDir: srcDir,
        removeFromVault: false,
        overwritePolicy: 'ask',
      });
      assert.equal(res.ok, true);
      const restoredBytes = await fsp.readFile(res.restoredPath);
      assert.equal(Buffer.compare(restoredBytes, jpgBytes), 0);
    });

    await test('4. Hide multiple images & search/collection filtering', async () => {
      const folderId = crypto.randomUUID();
      dbService.createFolder(folderId, 'Family Photos');
      const p1 = path.join(srcDir, 'photo1.png');
      const p2 = path.join(srcDir, 'photo2.webp');
      await fsp.writeFile(p1, crypto.randomBytes(32 * 1024));
      await fsp.writeFile(p2, crypto.randomBytes(48 * 1024));

      const r1 = await fileService.encryptAndStageFile(p1, { folderId });
      const r2 = await fileService.encryptAndStageFile(p2, { folderId });
      await fileService.confirmRemoveOriginalSource([r1.id, r2.id]);

      const listed = dbService.listFiles({ folderId, search: 'photo' });
      assert.equal(listed.length, 2);
      assert.equal(fs.existsSync(p1), false);
      assert.equal(fs.existsSync(p2), false);
    });

    // Multi-chunk large MP4 test (3.4 MB -> spans 4 streaming 1 MiB AES-256-GCM chunks)
    const largeMp4Bytes = crypto.randomBytes(3.4 * 1024 * 1024);
    const largeMp4Path = path.join(srcDir, 'large_video.mp4');
    await fsp.writeFile(largeMp4Path, largeMp4Bytes);
    let largeMp4Id = '';

    await test('5. Hide large multi-chunk MP4 using streaming encryption', async () => {
      const staged = await fileService.encryptAndStageFile(largeMp4Path);
      const rem = await fileService.confirmRemoveOriginalSource([staged.id]);
      assert.equal(rem[0].ok, true);
      largeMp4Id = staged.id;

      // Test random-access range decryption across chunk boundary (around 1 MiB mark)
      const start = 1024 * 1024 - 500;
      const end = 1024 * 1024 + 500;
      const { buffer } = await encryption.decryptByteRange(
        staged.encrypted_path,
        vaultService.getVaultKey(),
        staged.id,
        start,
        end
      );
      assert.equal(Buffer.compare(buffer, largeMp4Bytes.subarray(start, end + 1)), 0);
    });

    await test('6. Restore large MP4 & verify exact content + 7. Restore to different folder', async () => {
      const res = await fileService.restoreFile(largeMp4Id, {
        destinationDir: restoreOtherDir,
        removeFromVault: false,
      });
      assert.equal(res.ok, true);
      assert.equal(path.dirname(res.restoredPath), restoreOtherDir);
      const restored = await fsp.readFile(res.restoredPath);
      assert.equal(Buffer.compare(restored, largeMp4Bytes), 0);
    });

    await test('8. Handle duplicate filenames safely (ask conflict, rename, overwrite)', async () => {
      const askRes = await fileService.restoreFile(largeMp4Id, {
        destinationDir: restoreOtherDir,
        overwritePolicy: 'ask',
      });
      assert.equal(askRes.conflict, true);

      const renameRes = await fileService.restoreFile(largeMp4Id, {
        destinationDir: restoreOtherDir,
        overwritePolicy: 'rename',
      });
      assert.equal(renameRes.ok, true);
      assert.ok(path.basename(renameRes.restoredPath).includes('(1)'));

      const overwriteRes = await fileService.restoreFile(largeMp4Id, {
        destinationDir: restoreOtherDir,
        overwritePolicy: 'overwrite',
      });
      assert.equal(overwriteRes.ok, true);
    });

    await test('9. Handle insufficient storage gracefully without losing original file', async () => {
      const docPath = path.join(srcDir, 'secret_notes.txt');
      await fsp.writeFile(docPath, 'Top secret vault document content');
      const origFn = vaultService.getAvailableDiskBytes.bind(vaultService);
      vaultService.getAvailableDiskBytes = async () => 1024; // Simulate 1 KB free disk

      await assert.rejects(
        () => fileService.encryptAndStageFile(docPath),
        /Insufficient storage space/
      );
      assert.equal(fs.existsSync(docPath), true, 'Original file must remain untouched');
      vaultService.getAvailableDiskBytes = origFn;
    });

    await test('10. Detect corrupted/tampered encrypted file via GCM authentication tag', async () => {
      const fileRec = dbService.getFileById(hiddenJpgId);
      const tamperedCopy = path.join(tmpRoot, 'tampered.pvlt');
      const raw = await fsp.readFile(fileRec.encrypted_path);
      raw[45] ^= 0xff; // Flip 1 byte in encrypted payload
      await fsp.writeFile(tamperedCopy, raw);

      await assert.rejects(
        () =>
          encryption.verifyEncryptedFileIntegrity(tamperedCopy, vaultService.getVaultKey(), fileRec.id, {
            baseIV: fileRec.encryption_iv,
            fileSize: fileRec.file_size,
            authTag: fileRec.authentication_tag,
          }),
        /unable to authenticate|Unsupported state/i
      );
    });

    await test('11. Password change & Recovery Key password reset flow', async () => {
      const newPwd = 'NewUltraSecure#99';
      const chg = await vaultService.changePassword(masterPwd, newPwd);
      assert.equal(chg.ok, true);

      await vaultService.lockVault();
      const oldAttempt = await vaultService.unlockVault(masterPwd);
      assert.equal(oldAttempt.ok, false);

      const newAttempt = await vaultService.unlockVault(newPwd);
      assert.equal(newAttempt.ok, true);

      // Recovery key reset
      await vaultService.lockVault();
      const recReset = await vaultService.recoverWithKey(savedRecoveryKey, masterPwd);
      assert.equal(recReset.ok, true);
      assert.equal(vaultService.isUnlocked(), true);
    });

    await test('12. Crash recovery during encryption preserves original & cleans temp files', async () => {
      const crashFileId = crypto.randomUUID();
      const crashTxId = crypto.randomUUID();
      const orphanTmp = path.join(vaultService.encryptedDir, `${crashFileId}.pvlt.tmp`);
      await fsp.writeFile(orphanTmp, 'partial-encrypted-garbage');

      const crashSource = path.join(srcDir, 'crash_source.txt');
      await fsp.writeFile(crashSource, 'must survive crash');

      dbService.insertVaultFile({
        id: crashFileId,
        original_name: 'crash_source.txt',
        original_extension: '.txt',
        original_path: crashSource,
        encrypted_path: path.join(vaultService.encryptedDir, `${crashFileId}.pvlt`),
        mime_type: 'text/plain',
        file_size: 18,
        encrypted_size: 0,
        file_type: 'document',
        sha256_checksum: 'abc',
        encryption_iv: '00'.repeat(12),
        authentication_tag: '00'.repeat(16),
        status: 'ENCRYPTING',
        source_removed: 0,
      });
      dbService.createJournalEntry({
        id: crashTxId,
        file_id: crashFileId,
        operation: 'HIDE',
        state: 'ENCRYPTING',
        source_path: crashSource,
        temp_path: orphanTmp,
        target_path: path.join(vaultService.encryptedDir, `${crashFileId}.pvlt`),
      });

      const report = await vaultService.recoverInterruptedTransactions();
      assert.ok(report.some((r) => r.id === crashTxId && r.action === 'rolled_back'));
      assert.equal(fs.existsSync(orphanTmp), false);
      assert.equal(fs.existsSync(crashSource), true);
      assert.equal(dbService.getFileById(crashFileId).status, 'FAILED');
    });

    await test('13. Crash recovery during restore keeps encrypted vault copy intact & wipes temp plaintext', async () => {
      const txId = crypto.randomUUID();
      const tempPlain = path.join(vaultService.tempDir, 'orphan_plain.tmp');
      await fsp.writeFile(tempPlain, 'partial-plaintext');
      dbService.updateFileStatus(hiddenJpgId, 'RESTORING');
      dbService.createJournalEntry({
        id: txId,
        file_id: hiddenJpgId,
        operation: 'RESTORE',
        state: 'RESTORING',
        temp_path: tempPlain,
      });

      await vaultService.recoverInterruptedTransactions();
      assert.equal(fs.existsSync(tempPlain), false);
      assert.equal(dbService.getFileById(hiddenJpgId).status, 'HIDDEN');
    });

    await test('14. Source deletion failure preserves vault copy & Backup/Trash work end-to-end', async () => {
      const lockedSrc = path.join(srcDir, 'locked_doc.txt');
      await fsp.writeFile(lockedSrc, 'Locked file simulation');
      const staged = await fileService.encryptAndStageFile(lockedSrc);

      // Hold an open file handle on Windows to test or simulate EBUSY/EPERM unlink failure
      const origUnlink = fsp.unlink;
      fsp.unlink = async (p) => {
        if (p === lockedSrc) {
          const e = new Error('EBUSY: resource busy or locked');
          e.code = 'EBUSY';
          throw e;
        }
        return origUnlink(p);
      };

      const failRes = await fileService.confirmRemoveOriginalSource([staged.id]);
      assert.equal(failRes[0].ok, false);
      assert.equal(failRes[0].sourceStillExists, true);
      assert.equal(dbService.getFileById(staged.id).status, 'SOURCE_REMOVAL_PENDING');
      assert.equal(fs.existsSync(staged.encrypted_path), true);

      // Restore unlink & retry
      fsp.unlink = origUnlink;
      const retryRes = await fileService.confirmRemoveOriginalSource([staged.id]);
      assert.equal(retryRes[0].ok, true);
      assert.equal(dbService.getFileById(staged.id).status, 'HIDDEN');

      // Encrypted backup round-trip
      const backupFile = path.join(tmpRoot, 'vault.pvbackup');
      const bRes = await backupService.createEncryptedBackup(backupFile, 'BackupPass123!');
      assert.equal(bRes.ok, true);
      assert.equal(fs.existsSync(backupFile), true);

      // Trash -> Restore -> Permanent delete
      dbService.moveToTrash(staged.id);
      assert.equal(dbService.getFileById(staged.id).status, 'TRASHED');
      dbService.restoreFromTrash(staged.id);
      assert.equal(dbService.getFileById(staged.id).status, 'HIDDEN');
      await fileService.deletePermanently(staged.id);
      assert.equal(dbService.getFileById(staged.id), null);
      assert.equal(fs.existsSync(staged.encrypted_path), false);
    });

    await test('15. Batch 1,000-image import, hide, export/restore, and conflict resolution', async () => {
      const batchSrcDir = path.join(tmpRoot, 'batch-1000-src');
      const batchExportDir = path.join(tmpRoot, 'batch-1000-export');
      await fsp.mkdir(batchSrcDir, { recursive: true });
      await fsp.mkdir(batchExportDir, { recursive: true });

      const totalImages = 1000;
      const samplePayload = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(2048)]);
      await Promise.all(
        Array.from({ length: totalImages }, (_, idx) => {
          const buf = Buffer.from(samplePayload);
          buf.writeUInt32BE(idx, 12);
          return fsp.writeFile(path.join(batchSrcDir, `img_${String(idx).padStart(4, '0')}.jpg`), buf);
        })
      );

      // Inspect folder of 1,000 images
      const inspected = await fileService.inspectCandidatePaths([batchSrcDir]);
      assert.equal(inspected.length, totalImages, 'Must inspect all 1,000 images without truncation');

      // Batch hide/encrypt
      let lastHidePct = 0;
      const hideRes = await fileService.hideBatch(
        inspected.map((i) => i.path),
        {
          concurrency: 4,
          onBatchProgress: (p) => {
            lastHidePct = p.percent;
          },
        }
      );
      assert.equal(hideRes.succeeded.length, totalImages);
      assert.equal(hideRes.failed.length, 0);
      assert.equal(lastHidePct, 100);

      // Confirm remove all 1,000 original images
      const hiddenIds = hideRes.succeeded.map((r) => r.id);
      const remRes = await fileService.confirmRemoveOriginalSource(hiddenIds, { concurrency: 4 });
      assert.equal(remRes.length, totalImages);
      assert.ok(remRes.every((r) => r.ok));
      const remainingOriginals = await fsp.readdir(batchSrcDir);
      assert.equal(remainingOriginals.length, 0, 'All 1,000 original images should be removed after confirmation');

      // Batch export/restore all 1,000 images
      let lastRestorePct = 0;
      const restoreRes = await fileService.restoreBatch(hiddenIds, {
        destinationDir: batchExportDir,
        removeFromVault: false,
        overwritePolicy: 'ask',
        concurrency: 4,
        onBatchProgress: (p) => {
          lastRestorePct = p.percent;
        },
      });
      assert.equal(restoreRes.restored.length, totalImages);
      assert.equal(restoreRes.failed.length, 0);
      assert.equal(restoreRes.conflicts.length, 0);
      assert.equal(lastRestorePct, 100);

      // Verify restored files on disk & spot-check content
      const exportedFiles = await fsp.readdir(batchExportDir);
      assert.equal(exportedFiles.length, totalImages);
      const check500 = await fsp.readFile(path.join(batchExportDir, 'img_0500.jpg'));
      assert.equal(check500.readUInt32BE(12), 500);

      // Re-export to same folder with 'ask' -> 1,000 conflicts detected; then 'rename' -> 1,000 renamed copies
      const conflictRes = await fileService.restoreBatch(hiddenIds, {
        destinationDir: batchExportDir,
        overwritePolicy: 'ask',
        concurrency: 4,
      });
      assert.equal(conflictRes.conflicts.length, totalImages);

      const renameRes = await fileService.restoreBatch(
        conflictRes.conflicts.map((c) => c.fileId),
        {
          destinationDir: batchExportDir,
          overwritePolicy: 'rename',
          concurrency: 4,
        }
      );
      assert.equal(renameRes.restored.length, totalImages);
      assert.equal((await fsp.readdir(batchExportDir)).length, totalImages * 2);
    });

    await test('16. Vault Storage Location migration, Explorer hide attribute, and encrypted storage audit', async () => {
      // Audit current vault location (images, videos, documents encrypted; 0 plaintext)
      const auditBefore = await vaultService.auditVaultStorage({ verifyTags: true });
      assert.equal(auditBefore.ok, true);
      assert.equal(auditBefore.unencryptedFiles.length, 0);
      assert.ok(auditBefore.byType.image >= 1000);
      assert.ok(auditBefore.byType.video >= 1);

      // Hide folder attribute toggle
      const hideFolderRes = await vaultService.setVaultFolderHidden(true);
      assert.equal(hideFolderRes.ok, true);
      assert.equal(dbService.getSetting('hide_vault_folder'), 'true');

      // Migrate vault storage location to a brand-new folder
      const migratedVaultDir = path.join(tmpRoot, 'custom-drive-vault');
      vaultService.configPath = path.join(tmpRoot, 'vault-config.json');
      const migRes = await vaultService.migrateVaultStorage(migratedVaultDir, thumbnailService);
      assert.equal(migRes.ok, true);
      assert.equal(path.resolve(vaultService.vaultDir), path.resolve(migratedVaultDir));
      assert.equal(path.resolve(thumbnailService.thumbsDir), path.resolve(path.join(migratedVaultDir, 'thumbnails')));
      assert.equal(fs.existsSync(vaultService.configPath), true);

      // Verify all encrypted files in new location pass GCM audit with 0 plaintext
      const auditAfter = await vaultService.auditVaultStorage({ verifyTags: true });
      assert.equal(auditAfter.ok, true);
      assert.equal(auditAfter.unencryptedFiles.length, 0);
      assert.equal(auditAfter.verifiedCount, auditBefore.verifiedCount);

      // Restore video from new vault location to confirm end-to-end decrypt works post-migration
      const postMigExport = path.join(tmpRoot, 'post-migration-export');
      const rVid = await fileService.restoreFile(largeMp4Id, { destinationDir: postMigExport });
      assert.equal(rVid.ok, true);
      assert.equal(Buffer.compare(await fsp.readFile(rVid.restoredPath), largeMp4Bytes), 0);
    });

    console.log(`\nALL ${passed} TEST SUITES PASSED SUCCESSFULLY.\n`);
  } finally {
    dbService.close();
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}

runTests().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
