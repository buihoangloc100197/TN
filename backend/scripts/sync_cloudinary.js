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

const PROCESSED_SUBDIRS = [
  'processed-videos',
  'extracted-audio',
  'dubbed-audio',
  'subtitles',
];
const ALL_SUBDIRS = ['raw-videos', ...PROCESSED_SUBDIRS];

function collectLocalAssets(storageRoot, includeRaw) {
  const dirs = includeRaw ? ALL_SUBDIRS : PROCESSED_SUBDIRS;
  const results = [];
  for (const sub of dirs) {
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

  if (args.has('--sync') || args.has('--processed')) {
    const includeRaw = args.has('--all');
    const assets = collectLocalAssets(storageRoot, includeRaw);
    console.log(
      `[Sync] Tìm thấy ${assets.length} tệp (${includeRaw ? 'bao gồm raw-videos' : 'video đã xử lý + audio + phụ đề'}) trong backend/storage/...`
    );
    let okCount = 0;
    let skipCount = 0;
    let errCount = 0;
    for (const item of assets) {
      if (!args.has('--force') && adapter.getRecord(item.storageKey)?.secureUrl) {
        skipCount += 1;
        continue;
      }
      const mb = (fs.statSync(item.fullPath).size / (1024 * 1024)).toFixed(1);
      console.log(`  [UP] ${item.storageKey} (${mb} MB)...`);
      try {
        const rec = await adapter.uploadLocalFile(item.storageKey, item.fullPath, {
          compressIfOversize: true,
        });
        if (rec) {
          okCount += 1;
          const upMb = (rec.bytes / (1024 * 1024)).toFixed(2);
          console.log(
            `  [OK] ${item.storageKey} -> ${upMb} MB${rec.compressedForCloud ? ' (đã nén)' : ''} | ${rec.secureUrl}`
          );
        }
      } catch (err) {
        errCount += 1;
        console.error(`  [ERR] ${item.storageKey}:`, err?.message || err);
      }
    }
    console.log(`[Sync Done] Uploaded: ${okCount}, Skipped(existing): ${skipCount}, Errors: ${errCount}`);
    if (errCount > 0) process.exit(1);
  }
}

main().catch((err) => {
  console.error('[Cloudinary CLI Error]', err?.message || err);
  process.exit(1);
});
