const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const encryption = require('./encryption.service');

class ThumbnailService {
  constructor({ thumbsDir, nativeImage = null }) {
    this.thumbsDir = thumbsDir;
    this.nativeImage = nativeImage;
  }

  async createEncryptedImageThumbnail(sourcePath, fileId, vaultKey) {
    if (!this.nativeImage) return null;
    try {
      const img = this.nativeImage.createFromPath(sourcePath);
      if (!img || img.isEmpty()) return null;

      const size = img.getSize();
      const maxDim = 420;
      const resized =
        size.width > maxDim || size.height > maxDim
          ? img.resize(size.width >= size.height ? { width: maxDim } : { height: maxDim })
          : img;

      const jpegBuf = resized.toJPEG(80);
      const encryptedThumb = encryption.encryptBuffer(jpegBuf, vaultKey, `thumb:${fileId}`);
      const thumbPath = path.join(this.thumbsDir, `${fileId}.pvthumb`);
      await fsp.mkdir(this.thumbsDir, { recursive: true });
      await fsp.writeFile(thumbPath, encryptedThumb);

      return {
        thumbnailPath: thumbPath,
        width: size.width,
        height: size.height,
      };
    } catch {
      return null;
    }
  }

  async saveEncryptedThumbnailFromDataUrl(fileId, dataUrl, vaultKey) {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return null;
    }
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;
    const rawBuf = Buffer.from(base64, 'base64');
    const encryptedThumb = encryption.encryptBuffer(rawBuf, vaultKey, `thumb:${fileId}`);
    const thumbPath = path.join(this.thumbsDir, `${fileId}.pvthumb`);
    await fsp.mkdir(this.thumbsDir, { recursive: true });
    await fsp.writeFile(thumbPath, encryptedThumb);
    return thumbPath;
  }

  async readDecryptedThumbnail(thumbnailPath, fileId, vaultKey) {
    if (!thumbnailPath || !fs.existsSync(thumbnailPath)) return null;
    const encBuf = await fsp.readFile(thumbnailPath);
    return encryption.decryptBuffer(encBuf, vaultKey, `thumb:${fileId}`);
  }
}

module.exports = ThumbnailService;
