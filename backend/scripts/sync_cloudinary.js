/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');

const backendRoot = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(backendRoot, '.env') });

const { CloudinaryStorageAdapter } = require(path.join(
  backendRoot,
  'dist',
  'infrastructure',
  'storage',
  'cloudinary-storage.js'
));

const SYNC_SUBDIRS = [
  'raw-videos',
  'processed-videos',
  'extracted-audio',
  'dubbed-audio',
  'subtitles',
];

function collectLocalAssets(storageRoot) {
  const results = [];
  for (const sub of SYNC_SUBDIRS) {
    const dir = path.join(storageRoot, sub);
    if (!fs.existsSync(dir)) continue;
    const stack = [dir];
    while (stack.length > 0) {
      const cur = stack.pop();
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const fullPath = path.join(cur, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (entry.isFile() && !entry.name.startsWith('.')) {
          const relKey = path.relative(storageRoot, fullPath).replace(/\\/g, '/');
          results.push({ storageKey: relKey, fullPath });
        }
      }
    }
  }
  return results;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const storageRoot = path.join(backendRoot, 'storage');
  const adapter = new CloudinaryStorageAdapter(storageRoot);
  const status = adapter.getStatus();

  console.log('[Cloudinary Status]', JSON.stringify(status, null, 2));

  if (!adapter.isEnabled()) {
    console.log(
      '\n[Chưa kích hoạt] Hãy điền CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET vào backend/.env rồi chạy lại:'
    );
    console.log('  node backend/scripts/sync_cloudinary.js --ping');
    console.log('  node backend/scripts/sync_cloudinary.js --sync');
    process.exit(0);
  }

  const pingRes = await adapter.ping();
  console.log('[Cloudinary Ping]', JSON.stringify(pingRes));
  if (!pingRes.ok) {
    process.exit(1);
  }

  if (args.has('--sync')) {
    const assets = collectLocalAssets(storageRoot);
    console.log(`[Sync] Tìm thấy ${assets.length} tệp trong backend/storage/...`);
    let okCount = 0;
    let skipCount = 0;
    for (const item of assets) {
      if (!args.has('--force') && adapter.getRecord(item.storageKey)?.secureUrl) {
        skipCount += 1;
        continue;
      }
      try {
        const rec = await adapter.uploadLocalFile(item.storageKey, item.fullPath);
        if (rec) {
          okCount += 1;
          console.log(`  [OK] ${item.storageKey} -> ${rec.secureUrl}`);
        }
      } catch (err) {
        console.error(`  [ERR] ${item.storageKey}:`, err?.message || err);
      }
    }
    console.log(`[Sync Done] Uploaded: ${okCount}, Skipped(existing): ${skipCount}`);
  }
}

main().catch((err) => {
  console.error('[Cloudinary CLI Error]', err?.message || err);
  process.exit(1);
});
