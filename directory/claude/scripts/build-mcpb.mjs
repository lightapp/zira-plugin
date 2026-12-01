// Builds servers/zira.mcpb (a ZIP of servers/zira-mcpb/) byte for byte the same on every run:
// stored entries, sorted names, a fixed timestamp. `--check` exits 1 when the committed file differs.
// Claude Code reads the bundle's platform_overrides to start Zira's MCP server through
// runtime/zira-node.sh (macOS, Linux) or runtime/zira-node.ps1 (Windows).
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'servers', 'zira-mcpb');
const output = path.join(root, 'servers', 'zira.mcpb');

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function buildMcpb(dir = source) {
  const names = readdirSync(dir).filter(n => !n.startsWith('.')).sort();
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // 2026-01-01 00:00
  const locals = [], centrals = [];
  let offset = 0;
  for (const name of names) {
    const data = readFileSync(path.join(dir, name));
    const file = Buffer.from(name, 'utf8'), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8); local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(file.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, file, data); centrals.push(central, file);
    offset += local.length + file.length + data.length;
  }
  const dirBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const built = buildMcpb();
  if (process.argv.includes('--check')) {
    const same = existsSync(output) && Buffer.compare(readFileSync(output), built) === 0;
    console.log(same ? 'servers/zira.mcpb is current' : 'servers/zira.mcpb is stale: run node scripts/build-mcpb.mjs');
    process.exitCode = same ? 0 : 1;
  } else {
    writeFileSync(output, built);
    console.log(`Wrote ${path.relative(root, output)} (${built.length} bytes)`);
  }
}
