'use strict';
// Last resort for public encrypted chunks only. Never pass a Steam client,
// credential, manifest request code, proxy or CDN authorization to HTTP.
const http=require('node:http');
const zlib=require('node:zlib');
const {symmetricDecrypt}=require('@doctormckay/steam-crypto');
const {check,sha}=require('./local');
const failure='HTTP 备用数据块校验失败，已停止下载。';
function receive(server,depot,hash){
  const valid=name=>typeof name==='string'&&/^(?:[a-z0-9-]+\.)+steamcontent\.com$/i.test(name);
  check(valid(server.Host)&&valid(server.vhost)&&server.usetokenauth===0&&
    server.https_support==='unavailable'&&Number.isSafeInteger(depot)&&depot>0&&/^[0-9a-f]{40}$/.test(hash),failure);
  return new Promise((resolve,reject)=>{
    const req=http.get({
      hostname:server.Host,agent:false,path:'/depot/'+depot+'/chunk/'+hash,
      headers:{Host:server.vhost,'Accept-Encoding':'identity','User-Agent':'Valve/Steam HTTP Client 1.0'}
    },res=>{
      if(res.statusCode!==200){
        reject(Object.assign(Error('HTTP error '+res.statusCode),{statusCode:res.statusCode}));
        res.destroy(); return;
      }
      const buffers=[];
      let size=0;
      res.on('error',reject);
      res.on('data',part=>{
        size+=part.length;
        if(size>20*1024**2){res.destroy(Error(failure));return}
        buffers.push(part);
      });
      res.on('end',()=>resolve(Buffer.concat(buffers)));
    });
    const timer=setTimeout(()=>req.destroy(Error('Request timed out')),12000);
    timer.unref();
    req.on('close',()=>clearTimeout(timer));
    req.on('error',reject);
  });
}
async function chunk(server,depot,hash,length,key){
  check(Number.isSafeInteger(length)&&length>0&&length<=16*1024**2,failure);
  const bytes=await receive(server,depot,hash);
  try {
    const frame=symmetricDecrypt(bytes,key);
    let data;
    if(frame.subarray(0,4).toString()==='VSZa'){
      check(frame.length>23 && frame.readUInt32LE(frame.length-11)===length &&
        frame.subarray(-3).toString()==='zsv',failure);
      data=zlib.zstdDecompressSync(frame.subarray(8,-15),{maxOutputLength:length});
    }else{
      check(frame.length>22 && frame.subarray(0,3).toString()==='VZa' &&
        frame.subarray(-2).toString()==='zv' && frame.readUInt32LE(frame.length-6)===length &&
        frame.readUInt32LE(8)<=16*1024**2,failure);
      data=await require('steam-user/components/cdn_compression.js').unzip(frame);
    }
    check(data.length===length && sha(data)===hash,failure);
    return data;
  }catch{throw Error(failure)}
}
module.exports={chunk};
