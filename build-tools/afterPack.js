const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const projectRoot = path.resolve(__dirname, '..');
  const rceditPath = path.join(projectRoot, 'build-tools', 'rcedit-x64.exe');
  const iconPath = path.join(projectRoot, 'resources', 'icons', 'icon.ico');
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);

  if (!fs.existsSync(rceditPath) || !fs.existsSync(iconPath) || !fs.existsSync(exePath)) {
    throw new Error(`afterPack missing file: rcedit=${fs.existsSync(rceditPath)} icon=${fs.existsSync(iconPath)} exe=${fs.existsSync(exePath)}`);
  }

  const version = context.packager.appInfo.version || '1.0.0';
  execFileSync(
    rceditPath,
    [
      exePath,
      '--set-icon',
      iconPath,
      '--set-version-string',
      'ProductName',
      'PrivateVault',
      '--set-version-string',
      'FileDescription',
      'PrivateVault — Encrypted Image, Video & Document Vault',
      '--set-version-string',
      'CompanyName',
      'PrivateVault Security',
      '--set-version-string',
      'LegalCopyright',
      'Copyright © 2026 PrivateVault Security',
      '--set-file-version',
      version,
      '--set-product-version',
      version,
    ],
    { stdio: 'inherit' }
  );
  console.log(`  • embedded PrivateVault icon & version metadata into ${path.basename(exePath)}`);
};
