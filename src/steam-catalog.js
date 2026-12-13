'use strict';
const path = require('node:path');
const fs = require('node:fs');

// Read only public product information for ARK and its DLC. Skip unrelated
// app records by size. Version 29 uses a shared table for KeyValues keys.
function openProducts(steam) {
  const file = path.join(steam, 'appcache', 'appinfo.vdf');
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    function read(offset, length) {
      if (offset < 0 || length < 0 || offset + length > size || length > 16 * 1024 ** 2)
        throw Error('Invalid product data range');
      const buf = Buffer.alloc(length);
      if (fs.readSync(fd, buf, 0, length, offset) !== length) throw Error('Incomplete product cache');
      return buf;
    }
    const head = read(0, 16);
    const version = head.readUInt32LE();
    if (![0x07564428, 0x07564429].includes(version)) throw Error('Unsupported Steam cache');
    const indexed = version === 0x07564429;
    const end = indexed ? Number(head.readBigUInt64LE(8)) : size;
    let keys;
    if (indexed) {
      const table = read(end, size - end);
      const count = table.readUInt32LE();
      if (count > 200000) throw Error('Invalid key count');
      keys = table.toString('utf8', 4).split('\0', count);
      if (keys.length !== count) throw Error('Incomplete key table');
    }
    const index = new Map();
    let page, start = -1;
    for (let p = indexed ? 16 : 8; p + 4 <= end;) {
      if (!page || p + 8 > start + page.length) {
        start = p;
        page = read(start, Math.min(end - start, 65536));
      }
      const id = page.readUInt32LE(p - start);
      if (!id) break;
      const length = page.readUInt32LE(p - start + 4);
      if (length < 61 || p + length + 8 > end || index.size >= 250000)
        throw Error('Invalid app record');
      index.set(id, [p + 68, length - 60]);
      p += length + 8;
    }
    return {
      get(id) {
        const record = index.get(id);
        if (!record || record[1] > 4 * 1024 ** 2) return;
        try {
          const data = read(...record);
          let pos = 0, fields = 0;
          function string() {
            const last = data.indexOf(0, pos);
            if (last < 0) throw Error('Unterminated string');
            const value = data.toString('utf8', pos, last);
            pos = last + 1;
            return value;
          }
          function object(depth) {
            if (depth > 32) throw Error('Overly nested app record');
            const out = Object.create(null);
            while (pos < data.length && ++fields <= 50000) {
              const type = data[pos++];
              if (type === 8 || type === 11) return out;
              const name = keys ? keys[data.readUInt32LE(pos)] : string();
              if (keys) pos += 4;
              if (name === undefined) throw Error('Missing key');
              if (type === 0) out[name] = object(depth + 1);
              else if (type === 1) out[name] = string();
              else if ([2, 3, 4, 6].includes(type)) {
                out[name] = data.readUInt32LE(pos);
                pos += 4;
              } else if ([7, 10].includes(type)) pos += 8;
              else throw Error('Unsupported field');
            }
            throw Error('Truncated app record');
          }
          const info = object(0).appinfo;
          if (+info?.appid === id) return info;
        } catch {
          // One incomplete or unsupported product must not hide the other DLC.
        }
      },
      close: () => fs.closeSync(fd),
    };
  } catch (e) {
    fs.closeSync(fd);
    throw e;
  }
}

module.exports = { openProducts };
