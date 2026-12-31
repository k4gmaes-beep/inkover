import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import '../extension/tools.js';

const dir = new URL('../extension/', import.meta.url);
const FILES = ['detect.js', 'tools.js', 'content.js', 'background.js', 'popup.html', 'popup.js', 'icons/16.png', 'icons/48.png', 'icons/128.png'];

/** Leave out `joinCode` for the Chrome Web Store copy: people then type it in the popup. */
export function extensionFiles({ appUrl, joinCode = null }) {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  const matches = Object.values(globalThis.BlotwardTools.TOOLS).flatMap((t) => t.hosts).map((h) => `https://${h}/*`);
  const manifest = {
    manifest_version: 3,
    name: 'Blotward',
    version,
    description: 'Keeps customer data and passwords out of AI tools. Checks happen on your computer.',
    minimum_chrome_version: '116',
    icons: { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' },
    permissions: ['storage', 'alarms'],
    host_permissions: [`${new URL(appUrl).protocol}//${new URL(appUrl).hostname}/*`],
    background: { service_worker: 'background.js' },
    action: { default_popup: 'popup.html', default_title: 'Blotward' },
    content_scripts: [{ matches, js: ['detect.js', 'tools.js', 'content.js'], run_at: 'document_start' }],
  };
  return {
    'manifest.json': Buffer.from(JSON.stringify(manifest, null, 2)),
    'config.json': Buffer.from(JSON.stringify({ server: appUrl, joinCode })),
    ...Object.fromEntries(FILES.map((f) => [f, readFileSync(new URL(f, dir))])),
  };
}

/** Minimal uncompressed ZIP writer: a handful of small text files needs no dependency. */
export function zip(files, folder = '') {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const path = Buffer.from(folder ? `${folder}/${name}` : name);
    const meta = Buffer.alloc(26);
    meta.writeUInt16LE(20, 0); // version needed
    meta.writeUInt16LE(0x21, 8); // date: 1980-01-01, so identical input gives an identical file
    meta.writeUInt32LE(crc32(data), 10);
    meta.writeUInt32LE(data.length, 14);
    meta.writeUInt32LE(data.length, 18);
    meta.writeUInt16LE(path.length, 22);
    const entry = Buffer.concat([Buffer.from('PK\x03\x04'), meta, path, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), meta, tail, path]));
    local.push(entry);
    offset += entry.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(dirBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dirBytes, end]);
}
