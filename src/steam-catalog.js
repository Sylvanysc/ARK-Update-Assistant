'use strict';
const path = require('node:path');
const fs = require('node:fs');

// Read only public product information for ARK and its DLC. Skip unrelated
// app records by size. Version 29 uses a shared table for KeyValues keys.
function decode(data,keys,id) {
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
      } else if ([7, 10].includes(type)) {
          out[name] = data.readBigUInt64LE(pos).toString();
          pos += 8;
        }
      else throw Error('Unsupported field');
    }
    throw Error('Truncated app record');
  }
  const info = object(0).appinfo;
  if (+info?.appid === id) return info;
}
function openProducts(steam) {
  const dir = path.join(steam,'appcache','appinfo');
  if (fs.existsSync(dir)) {
    const shards = fs.readdirSync(dir).filter(name=>/^appinfo_[0-9a-f]{2}[.]vdf$/i.test(name));
    if (shards.length) return sharded(dir,shards);
  }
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
          return decode(data, keys, id);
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

// Steam v42. Index record locations only. Decode payloads for requested apps
// on demand and reject a shard replaced between the index and payload reads.
function sharded(dir, names) {
  const {crc32}=require('node:zlib'), {hash}=require('node:crypto');
  const index=new Map(), seen=new Set();
  const read=(fd,offset,n)=>{
    if (!Number.isSafeInteger(n)||n<0||n>64*1024**2) throw Error('Invalid cache size');
    const b=Buffer.alloc(n);
    if(fs.readSync(fd,b,0,n,offset)!==n) throw Error('Incomplete cache');
    return b;
  };
  for(const name of names){
    const file=path.join(dir,name);
    let fd;
    try {
      fd=fs.openSync(file,'r');
      const head=read(fd,0,44), word=n=>head.readUInt32LE(n*4);
      const count=word(4), tableSize=word(5), keySize=word(7), payload=44+tableSize+keySize;
      if(word(0)!==0x0756442a || word(1)!==1 || word(2)>=word(3) ||
         word(2)!==parseInt(name.slice(8,10),16) || crc32(head.subarray(0,40))!==word(10) ||
         count*80>tableSize || word(6)>200000 || keySize>16*1024**2 ||
         payload+word(8)!==fs.fstatSync(fd).size || seen.size+count>250000) continue;
      const table=read(fd,44,tableSize), meta={file,head,payload,keySize,crc:crc32(table)};
      for(let i=0;i<count;i++){
        const id=table.readUInt32LE(i*80), offset=table.readUInt32LE(i*80+4), size=table.readUInt32LE(i*80+8);
        if(seen.has(id)){index.delete(id);continue;}
        seen.add(id);
        if(size>20 && size<=4*1024**2 && offset+size<=word(8))
          index.set(id,{meta,offset,size});
      }
    } catch { /* One busy shard does not invalidate unrelated entries. */ }
    finally {if(fd!==undefined)fs.closeSync(fd);}
  }
  return {
    get(id){
      const entry=index.get(id);
      if(!entry)return;
      const {meta,offset,size}=entry;
      let fd;
      try {
        fd=fs.openSync(meta.file,'r');
        if(!read(fd,0,44).equals(meta.head)) return;
        const strings=read(fd,meta.payload-meta.keySize,meta.keySize);
        if(crc32(strings,meta.crc)!==meta.head.readUInt32LE(36))return;
        const keys=strings.toString('utf8').split('\0',meta.head.readUInt32LE(24)+2);
        if(keys.pop()!=='' || keys.length!==meta.head.readUInt32LE(24))return;
        const record=read(fd,meta.payload+offset,size), data=record.subarray(20);
        if(hash('sha1',data)!==record.subarray(0,20).toString('hex'))return;
        return decode(data,keys,id);
      } catch {return;}
      finally {if(fd!==undefined)fs.closeSync(fd);}
    },
    close(){index.clear();}
  };
}
