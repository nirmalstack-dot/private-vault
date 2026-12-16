const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const MAGIC = Buffer.from('PVLT', 'ascii');
const FORMAT_VERSION = 0x02;
const HEADER_SIZE = 32;
const TAG_SIZE = 16;
const IV_SIZE = 12;
const DEFAULT_CHUNK_SIZE = 1024 * 1024; // 1 MiB streaming chunks
const SCRYPT_PARAMS = {
  N: 32768,
  r: 8,
  p: 1,
  maxmem: 128 * 1024 * 1024,
};

/**
 * Derive a 32-byte key from a password/secret and salt using scrypt.
 */
function deriveKeyScrypt(secret, saltBuffer, params = SCRYPT_PARAMS) {
  return new Promise((resolve, reject) => {
    const secretBuf = Buffer.isBuffer(secret) ? secret : Buffer.from(String(secret), 'utf8');
    crypto.scrypt(secretBuf, saltBuffer, 32, params, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(derivedKey);
    });
  });
}

/**
 * Split derived master secret into separate Key-Encryption-Key (KEK) and Password Verifier via HKDF.
 */
function splitDerivedKeys(masterDerived, saltBuffer) {
  const kek = Buffer.from(
    crypto.hkdfSync('sha256', masterDerived, saltBuffer, Buffer.from('privatevault-kek-v1'), 32)
  );
  const verifier = Buffer.from(
    crypto.hkdfSync('sha256', masterDerived, saltBuffer, Buffer.from('privatevault-verifier-v1'), 32)
  );
  return { kek, verifier };
}

/**
 * Zeroize one or more Buffers in memory.
 */
function zeroize(...buffers) {
  for (const buf of buffers) {
    if (Buffer.isBuffer(buf)) {
      buf.fill(0);
    }
  }
}

/**
 * Encrypt a 32-byte vault key with a Key-Encryption-Key using AES-256-GCM.
 */
function wrapKey(vaultKey, kek) {
  const iv = crypto.randomBytes(IV_SIZE);
  const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
  cipher.setAAD(Buffer.from('privatevault-keywrap-v1', 'utf8'));
  const encrypted = Buffer.concat([cipher.update(vaultKey), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: encrypted.toString('hex'),
  });
}

/**
 * Decrypt a wrapped vault key using KEK and verify its GCM tag.
 */
function unwrapKey(wrappedJson, kek) {
  const payload = typeof wrappedJson === 'string' ? JSON.parse(wrappedJson) : wrappedJson;
  const iv = Buffer.from(payload.iv, 'hex');
  const tag = Buffer.from(payload.tag, 'hex');
  const ct = Buffer.from(payload.ct, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', kek, iv);
  decipher.setAAD(Buffer.from('privatevault-keywrap-v1', 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/**
 * Create initial authentication material and a fresh 256-bit vault key + recovery key.
 */
async function createVaultCredentials(masterPassword) {
  const salt = crypto.randomBytes(32);
  const vaultKey = crypto.randomBytes(32);
  const masterDerived = await deriveKeyScrypt(masterPassword, salt);
  const { kek, verifier } = splitDerivedKeys(masterDerived, salt);

  let recoveryKey = null;
  let recoverySalt = null;
  let recoveryVerifier = null;
  let recoveryWrappedKey = null;

  try {
    const wrappedVaultKey = wrapKey(vaultKey, kek);

    // Generate human-readable 24-character recovery key (PVLT-XXXX-XXXX-XXXX-XXXX-XXXX)
    const rawRecovery = crypto.randomBytes(15).toString('hex').toUpperCase();
    recoveryKey = `PVLT-${rawRecovery.slice(0, 4)}-${rawRecovery.slice(4, 8)}-${rawRecovery.slice(8, 12)}-${rawRecovery.slice(12, 16)}-${rawRecovery.slice(16, 20)}`;
    recoverySalt = crypto.randomBytes(32);
    const recDerived = await deriveKeyScrypt(recoveryKey, recoverySalt);
    const recSplit = splitDerivedKeys(recDerived, recoverySalt);
    recoveryVerifier = recSplit.verifier.toString('hex');
    recoveryWrappedKey = wrapKey(vaultKey, recSplit.kek);
    zeroize(recDerived, recSplit.kek, recSplit.verifier);

    return {
      vaultKey,
      recoveryKey,
      dbRecord: {
        password_salt: salt.toString('hex'),
        password_verifier: verifier.toString('hex'),
        wrapped_vault_key: wrappedVaultKey,
        recovery_salt: recoverySalt.toString('hex'),
        recovery_verifier: recoveryVerifier,
        recovery_wrapped_key: recoveryWrappedKey,
      },
    };
  } finally {
    zeroize(masterDerived, kek, verifier);
  }
}

/**
 * Verify a master password and unwrap the vault key in constant time.
 */
async function unlockWithPassword(masterPassword, userRecord) {
  const salt = Buffer.from(userRecord.password_salt, 'hex');
  const storedVerifier = Buffer.from(userRecord.password_verifier, 'hex');
  const masterDerived = await deriveKeyScrypt(masterPassword, salt);
  const { kek, verifier } = splitDerivedKeys(masterDerived, salt);

  try {
    if (verifier.length !== storedVerifier.length || !crypto.timingSafeEqual(verifier, storedVerifier)) {
      return { ok: false, vaultKey: null };
    }
    const vaultKey = unwrapKey(userRecord.wrapped_vault_key, kek);
    return { ok: true, vaultKey };
  } catch {
    return { ok: false, vaultKey: null };
  } finally {
    zeroize(masterDerived, kek, verifier);
  }
}

/**
 * Verify a recovery key and unwrap the vault key.
 */
async function unlockWithRecoveryKey(recoveryKeyInput, userRecord) {
  if (!userRecord.recovery_salt || !userRecord.recovery_verifier || !userRecord.recovery_wrapped_key) {
    return { ok: false, vaultKey: null };
  }
  const normalized = String(recoveryKeyInput || '').trim().toUpperCase();
  const salt = Buffer.from(userRecord.recovery_salt, 'hex');
  const storedVerifier = Buffer.from(userRecord.recovery_verifier, 'hex');
  const derived = await deriveKeyScrypt(normalized, salt);
  const { kek, verifier } = splitDerivedKeys(derived, salt);

  try {
    if (verifier.length !== storedVerifier.length || !crypto.timingSafeEqual(verifier, storedVerifier)) {
      return { ok: false, vaultKey: null };
    }
    const vaultKey = unwrapKey(userRecord.recovery_wrapped_key, kek);
    return { ok: true, vaultKey };
  } catch {
    return { ok: false, vaultKey: null };
  } finally {
    zeroize(derived, kek, verifier);
  }
}

/**
 * Re-wrap an existing vault key under a new master password (fresh salt + KEK).
 */
async function rewrapVaultKeyForNewPassword(vaultKey, newPassword) {
  const newSalt = crypto.randomBytes(32);
  const masterDerived = await deriveKeyScrypt(newPassword, newSalt);
  const { kek, verifier } = splitDerivedKeys(masterDerived, newSalt);
  try {
    const wrappedVaultKey = wrapKey(vaultKey, kek);
    return {
      password_salt: newSalt.toString('hex'),
      password_verifier: verifier.toString('hex'),
      wrapped_vault_key: wrappedVaultKey,
    };
  } finally {
    zeroize(masterDerived, kek, verifier);
  }
}

/**
 * Derive a unique 12-byte IV for chunk index `i` from a 12-byte baseIV.
 */
function deriveChunkIV(baseIV, chunkIndex) {
  const iv = Buffer.from(baseIV);
  const idxBuf = Buffer.allocUnsafe(8);
  idxBuf.writeBigUInt64BE(BigInt(chunkIndex), 0);
  for (let i = 0; i < 8; i++) {
    iv[4 + i] ^= idxBuf[i];
  }
  return iv;
}

function buildHeader(baseIV, fileSize, chunkSize = DEFAULT_CHUNK_SIZE) {
  const header = Buffer.alloc(HEADER_SIZE);
  MAGIC.copy(header, 0);
  header.writeUInt8(FORMAT_VERSION, 4);
  header.writeUInt32BE(chunkSize, 5);
  baseIV.copy(header, 9);
  header.writeBigUInt64BE(BigInt(fileSize), 21);
  return header;
}

function parseHeader(headerBuf) {
  if (!Buffer.isBuffer(headerBuf) || headerBuf.length < HEADER_SIZE) {
    throw new Error('Corrupted encrypted file: invalid header size.');
  }
  if (!headerBuf.subarray(0, 4).equals(MAGIC)) {
    throw new Error('Corrupted encrypted file: invalid PrivateVault signature.');
  }
  const version = headerBuf.readUInt8(4);
  if (version !== FORMAT_VERSION) {
    throw new Error(`Unsupported encrypted file format version: ${version}`);
  }
  const chunkSize = headerBuf.readUInt32BE(5);
  if (chunkSize < 1024 || chunkSize > 16 * 1024 * 1024) {
    throw new Error('Corrupted encrypted file: invalid chunk size.');
  }
  const baseIV = Buffer.from(headerBuf.subarray(9, 21));
  const originalSize = Number(headerBuf.readBigUInt64BE(21));
  return { version, chunkSize, baseIV, originalSize };
}

/**
 * Streamingly encrypt a source file into destination temp file using chunked AES-256-GCM.
 * Never loads the whole file into memory.
 */
async function encryptFileStream(sourcePath, destTempPath, vaultKey, fileId, onProgress) {
  if (!Buffer.isBuffer(vaultKey) || vaultKey.length !== 32) {
    throw new Error('Vault is locked or encryption key is invalid.');
  }
  const stat = await fsp.stat(sourcePath);
  const fileSize = stat.size;
  const chunkSize = DEFAULT_CHUNK_SIZE;
  const baseIV = crypto.randomBytes(IV_SIZE);
  const sha256 = crypto.createHash('sha256');

  await fsp.mkdir(path.dirname(destTempPath), { recursive: true });
  const srcHandle = await fsp.open(sourcePath, 'r');
  const outHandle = await fsp.open(destTempPath, 'w');

  let bytesProcessed = 0;
  let chunkIndex = 0;
  const tagDigest = crypto.createHmac('sha256', vaultKey);
  let lastTagHex = '';

  try {
    const header = buildHeader(baseIV, fileSize, chunkSize);
    await outHandle.write(header, 0, HEADER_SIZE, 0);
    let outOffset = HEADER_SIZE;

    if (fileSize === 0) {
      const chunkIV = deriveChunkIV(baseIV, 0);
      const aad = Buffer.from(`${fileId}:0:0`, 'utf8');
      const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey, chunkIV);
      cipher.setAAD(aad);
      cipher.final();
      const tag = cipher.getAuthTag();
      await outHandle.write(tag, 0, TAG_SIZE, outOffset);
      outOffset += TAG_SIZE;
      tagDigest.update(tag);
      lastTagHex = tag.toString('hex');
      if (onProgress) onProgress(100, 0, 0);
    } else {
      const readBuf = Buffer.allocUnsafe(chunkSize);
      while (bytesProcessed < fileSize) {
        const toRead = Math.min(chunkSize, fileSize - bytesProcessed);
        const { bytesRead } = await srcHandle.read(readBuf, 0, toRead, bytesProcessed);
        if (bytesRead === 0) break;

        const plainSlice = readBuf.subarray(0, bytesRead);
        sha256.update(plainSlice);

        const chunkIV = deriveChunkIV(baseIV, chunkIndex);
        const aad = Buffer.from(`${fileId}:${chunkIndex}:${bytesRead}`, 'utf8');
        const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey, chunkIV);
        cipher.setAAD(aad);
        const encryptedChunk = Buffer.concat([cipher.update(plainSlice), cipher.final()]);
        const tag = cipher.getAuthTag();

        await outHandle.write(encryptedChunk, 0, encryptedChunk.length, outOffset);
        outOffset += encryptedChunk.length;
        await outHandle.write(tag, 0, TAG_SIZE, outOffset);
        outOffset += TAG_SIZE;

        tagDigest.update(tag);
        lastTagHex = tag.toString('hex');

        bytesProcessed += bytesRead;
        chunkIndex += 1;
        if (onProgress) {
          onProgress(Math.round((bytesProcessed / fileSize) * 100), bytesProcessed, fileSize);
        }
      }
    }

    await outHandle.sync();
    const outStat = await outHandle.stat();
    const totalChunks = fileSize === 0 ? 1 : Math.ceil(fileSize / chunkSize);
    const expectedEncryptedSize = HEADER_SIZE + fileSize + totalChunks * TAG_SIZE;
    if (outStat.size !== expectedEncryptedSize) {
      throw new Error('Encrypted file size verification failed.');
    }

    const rootTag = totalChunks === 1 ? lastTagHex : tagDigest.digest('hex').slice(0, 32);

    return {
      fileSize,
      encryptedSize: outStat.size,
      sha256: sha256.digest('hex'),
      baseIV: baseIV.toString('hex'),
      authTag: rootTag,
      algorithm: 'aes-256-gcm',
    };
  } finally {
    await srcHandle.close().catch(() => {});
    await outHandle.close().catch(() => {});
  }
}

/**
 * Verify an encrypted vault file's header, size, and every chunk's AES-256-GCM authentication tag without keeping plaintext.
 */
async function verifyEncryptedFileIntegrity(encryptedPath, vaultKey, fileId, expectedMeta = {}) {
  const handle = await fsp.open(encryptedPath, 'r');
  try {
    const stat = await handle.stat();
    if (stat.size < HEADER_SIZE + TAG_SIZE) {
      throw new Error('Encrypted file is truncated or corrupted.');
    }
    const headerBuf = Buffer.allocUnsafe(HEADER_SIZE);
    await handle.read(headerBuf, 0, HEADER_SIZE, 0);
    const { chunkSize, baseIV, originalSize } = parseHeader(headerBuf);

    if (expectedMeta.baseIV && baseIV.toString('hex') !== expectedMeta.baseIV) {
      throw new Error('Encrypted file IV mismatch.');
    }
    if (typeof expectedMeta.fileSize === 'number' && originalSize !== expectedMeta.fileSize) {
      throw new Error('Encrypted file size metadata mismatch.');
    }

    const totalChunks = originalSize === 0 ? 1 : Math.ceil(originalSize / chunkSize);
    const expectedEncSize = HEADER_SIZE + originalSize + totalChunks * TAG_SIZE;
    if (stat.size !== expectedEncSize) {
      throw new Error('Encrypted file length does not match expected authenticated layout.');
    }

    const tagDigest = crypto.createHmac('sha256', vaultKey);
    let lastTagHex = '';
    let offset = HEADER_SIZE;
    let remaining = originalSize;

    for (let i = 0; i < totalChunks; i++) {
      const plainLen = originalSize === 0 ? 0 : Math.min(chunkSize, remaining);
      const buf = Buffer.allocUnsafe(plainLen + TAG_SIZE);
      const { bytesRead } = await handle.read(buf, 0, plainLen + TAG_SIZE, offset);
      if (bytesRead !== plainLen + TAG_SIZE) {
        throw new Error(`Encrypted chunk ${i} is truncated.`);
      }
      const ciphertext = buf.subarray(0, plainLen);
      const tag = buf.subarray(plainLen, plainLen + TAG_SIZE);

      const chunkIV = deriveChunkIV(baseIV, i);
      const aad = Buffer.from(`${fileId}:${i}:${plainLen}`, 'utf8');
      const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, chunkIV);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      decipher.update(ciphertext);
      decipher.final(); // Throws if GCM tag authentication fails!

      tagDigest.update(tag);
      lastTagHex = tag.toString('hex');
      offset += plainLen + TAG_SIZE;
      remaining -= plainLen;
    }

    const computedRootTag = totalChunks === 1 ? lastTagHex : tagDigest.digest('hex').slice(0, 32);
    if (expectedMeta.authTag && computedRootTag !== expectedMeta.authTag) {
      throw new Error('Root authentication tag mismatch.');
    }

    return { ok: true, originalSize, encryptedSize: stat.size };
  } finally {
    await handle.close().catch(() => {});
  }
}

/**
 * Streamingly decrypt an encrypted vault file to a destination path, verifying every GCM tag & SHA-256 checksum.
 */
async function decryptFileStream(encryptedPath, destTempPath, vaultKey, fileId, expectedMeta = {}, onProgress) {
  if (!Buffer.isBuffer(vaultKey) || vaultKey.length !== 32) {
    throw new Error('Vault is locked or decryption key is invalid.');
  }

  await fsp.mkdir(path.dirname(destTempPath), { recursive: true });
  const inHandle = await fsp.open(encryptedPath, 'r');
  const outHandle = await fsp.open(destTempPath, 'w');
  const sha256 = crypto.createHash('sha256');

  try {
    const stat = await inHandle.stat();
    if (stat.size < HEADER_SIZE + TAG_SIZE) {
      throw new Error('Corrupted encrypted file: incomplete header.');
    }

    const headerBuf = Buffer.allocUnsafe(HEADER_SIZE);
    await inHandle.read(headerBuf, 0, HEADER_SIZE, 0);
    const { chunkSize, baseIV, originalSize } = parseHeader(headerBuf);

    if (expectedMeta.baseIV && baseIV.toString('hex') !== expectedMeta.baseIV) {
      throw new Error('Encryption IV verification failed.');
    }
    if (typeof expectedMeta.fileSize === 'number' && originalSize !== expectedMeta.fileSize) {
      throw new Error('Original file size verification failed.');
    }

    const totalChunks = originalSize === 0 ? 1 : Math.ceil(originalSize / chunkSize);
    const expectedEncSize = HEADER_SIZE + originalSize + totalChunks * TAG_SIZE;
    if (stat.size !== expectedEncSize) {
      throw new Error('Encrypted file integrity check failed: unexpected file length.');
    }

    let inOffset = HEADER_SIZE;
    let outOffset = 0;
    let remaining = originalSize;
    const tagDigest = crypto.createHmac('sha256', vaultKey);
    let lastTagHex = '';

    for (let i = 0; i < totalChunks; i++) {
      const plainLen = originalSize === 0 ? 0 : Math.min(chunkSize, remaining);
      const chunkBuf = Buffer.allocUnsafe(plainLen + TAG_SIZE);
      const { bytesRead } = await inHandle.read(chunkBuf, 0, plainLen + TAG_SIZE, inOffset);
      if (bytesRead !== plainLen + TAG_SIZE) {
        throw new Error(`Corrupted encrypted file at chunk ${i}.`);
      }

      const ciphertext = chunkBuf.subarray(0, plainLen);
      const tag = chunkBuf.subarray(plainLen, plainLen + TAG_SIZE);

      const chunkIV = deriveChunkIV(baseIV, i);
      const aad = Buffer.from(`${fileId}:${i}:${plainLen}`, 'utf8');
      const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, chunkIV);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);

      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      if (plaintext.length !== plainLen) {
        throw new Error(`Decrypted chunk length mismatch at chunk ${i}.`);
      }

      if (plainLen > 0) {
        sha256.update(plaintext);
        await outHandle.write(plaintext, 0, plainLen, outOffset);
        outOffset += plainLen;
        plaintext.fill(0);
      }

      tagDigest.update(tag);
      lastTagHex = tag.toString('hex');
      inOffset += plainLen + TAG_SIZE;
      remaining -= plainLen;

      if (onProgress && originalSize > 0) {
        onProgress(Math.round((outOffset / originalSize) * 100), outOffset, originalSize);
      }
    }

    const computedRootTag = totalChunks === 1 ? lastTagHex : tagDigest.digest('hex').slice(0, 32);
    if (expectedMeta.authTag && computedRootTag !== expectedMeta.authTag) {
      throw new Error('Authentication tag verification failed.');
    }

    const digest = sha256.digest('hex');
    if (expectedMeta.sha256 && digest !== expectedMeta.sha256) {
      throw new Error('SHA-256 checksum verification failed: decrypted data does not match original.');
    }

    await outHandle.sync();
    if (onProgress && originalSize === 0) onProgress(100, 0, 0);

    return {
      fileSize: outOffset,
      sha256: digest,
    };
  } finally {
    await inHandle.close().catch(() => {});
    await outHandle.close().catch(() => {});
  }
}

/**
 * Decrypt a specific plaintext byte range [start, end] from an encrypted file in memory.
 * Used by the pv-media:// protocol handler for zero-disk-leakage video seeking and preview.
 */
async function decryptByteRange(encryptedPath, vaultKey, fileId, start, end) {
  if (!Buffer.isBuffer(vaultKey) || vaultKey.length !== 32) {
    throw new Error('Vault is locked.');
  }
  const handle = await fsp.open(encryptedPath, 'r');
  try {
    const headerBuf = Buffer.allocUnsafe(HEADER_SIZE);
    await handle.read(headerBuf, 0, HEADER_SIZE, 0);
    const { chunkSize, baseIV, originalSize } = parseHeader(headerBuf);

    if (originalSize === 0) {
      const tagBuf = Buffer.allocUnsafe(TAG_SIZE);
      await handle.read(tagBuf, 0, TAG_SIZE, HEADER_SIZE);
      const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, deriveChunkIV(baseIV, 0));
      decipher.setAAD(Buffer.from(`${fileId}:0:0`, 'utf8'));
      decipher.setAuthTag(tagBuf);
      decipher.final();
      return { buffer: Buffer.alloc(0), totalSize: 0 };
    }

    const clampedStart = Math.max(0, start);
    const clampedEnd = Math.min(originalSize - 1, end);
    if (clampedStart > clampedEnd) {
      return { buffer: Buffer.alloc(0), totalSize: originalSize };
    }

    const startChunk = Math.floor(clampedStart / chunkSize);
    const endChunk = Math.floor(clampedEnd / chunkSize);
    const totalChunks = Math.ceil(originalSize / chunkSize);
    const slices = [];

    for (let c = startChunk; c <= endChunk; c++) {
      const chunkPlainStart = c * chunkSize;
      const plainLen = c === totalChunks - 1 ? originalSize - chunkPlainStart : chunkSize;
      const fileOffset = HEADER_SIZE + c * (chunkSize + TAG_SIZE);

      const buf = Buffer.allocUnsafe(plainLen + TAG_SIZE);
      const { bytesRead } = await handle.read(buf, 0, plainLen + TAG_SIZE, fileOffset);
      if (bytesRead !== plainLen + TAG_SIZE) {
        throw new Error(`Encrypted chunk ${c} truncated.`);
      }

      const ciphertext = buf.subarray(0, plainLen);
      const tag = buf.subarray(plainLen, plainLen + TAG_SIZE);
      const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, deriveChunkIV(baseIV, c));
      decipher.setAAD(Buffer.from(`${fileId}:${c}:${plainLen}`, 'utf8'));
      decipher.setAuthTag(tag);
      const plainChunk = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

      const sliceStart = Math.max(0, clampedStart - chunkPlainStart);
      const sliceEnd = Math.min(plainLen, clampedEnd - chunkPlainStart + 1);
      slices.push(Buffer.from(plainChunk.subarray(sliceStart, sliceEnd)));
      plainChunk.fill(0);
    }

    return {
      buffer: Buffer.concat(slices),
      totalSize: originalSize,
    };
  } finally {
    await handle.close().catch(() => {});
  }
}

/**
 * Encrypt an arbitrary small Buffer (e.g. thumbnail JPEG/PNG or backup payload) with AES-256-GCM.
 */
function encryptBuffer(plainBuffer, vaultKey, aadLabel = 'privatevault-blob-v1') {
  const iv = crypto.randomBytes(IV_SIZE);
  const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey, iv);
  cipher.setAAD(Buffer.from(aadLabel, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, Buffer.from([1]), iv, tag, encrypted]);
}

/**
 * Decrypt a small Buffer encrypted with encryptBuffer.
 */
function decryptBuffer(encryptedBuffer, vaultKey, aadLabel = 'privatevault-blob-v1') {
  if (!Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length < 4 + 1 + IV_SIZE + TAG_SIZE) {
    throw new Error('Corrupted encrypted blob.');
  }
  if (!encryptedBuffer.subarray(0, 4).equals(MAGIC)) {
    throw new Error('Invalid encrypted blob header.');
  }
  const iv = encryptedBuffer.subarray(5, 5 + IV_SIZE);
  const tag = encryptedBuffer.subarray(5 + IV_SIZE, 5 + IV_SIZE + TAG_SIZE);
  const ciphertext = encryptedBuffer.subarray(5 + IV_SIZE + TAG_SIZE);
  const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, iv);
  decipher.setAAD(Buffer.from(aadLabel, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Compute SHA-256 of a file using streaming.
 */
function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

module.exports = {
  DEFAULT_CHUNK_SIZE,
  HEADER_SIZE,
  TAG_SIZE,
  deriveKeyScrypt,
  splitDerivedKeys,
  zeroize,
  wrapKey,
  unwrapKey,
  createVaultCredentials,
  unlockWithPassword,
  unlockWithRecoveryKey,
  rewrapVaultKeyForNewPassword,
  encryptFileStream,
  decryptFileStream,
  verifyEncryptedFileIntegrity,
  decryptByteRange,
  encryptBuffer,
  decryptBuffer,
  computeFileSha256,
};
