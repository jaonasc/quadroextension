const zlib = require('node:zlib');
const crc32 = require('crc-32');

// Small genuine ZIPs, including intentionally invalid metadata for boundary tests.
function zip(entries, { disk = 0 } = {}) {
  const local = [], central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const bytes = Buffer.from(entry.data ?? entry.bytes ?? 'image');
    const method = entry.method ?? 0;
    const compressed = method === 8 ? zlib.deflateRawSync(bytes) : bytes;
    const checksum = entry.crc ?? (crc32.buf(bytes) >>> 0);
    const size = entry.size ?? bytes.length;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50); head.writeUInt16LE(20, 4);
    head.writeUInt16LE(entry.flags ?? 0x800, 6); head.writeUInt16LE(method, 8);
    head.writeUInt32LE(checksum, 14); head.writeUInt32LE(compressed.length, 18); head.writeUInt32LE(size, 22);
    head.writeUInt16LE(name.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50); record.writeUInt16LE(0x314, 4); record.writeUInt16LE(20, 6);
    record.writeUInt16LE(entry.flags ?? 0x800, 8); record.writeUInt16LE(method, 10);
    record.writeUInt32LE(checksum, 16); record.writeUInt32LE(compressed.length, 20); record.writeUInt32LE(size, 24);
    record.writeUInt16LE(name.length, 28); record.writeUInt32LE(entry.externalAttributes ?? (((entry.mode ?? 0o100644) * 65536) >>> 0), 38);
    record.writeUInt32LE(offset, 42);
    local.push(head, name, compressed); central.push(record, name);
    offset += head.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(disk, 4); end.writeUInt16LE(disk, 6);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
module.exports = { zip, makeZip: zip };
