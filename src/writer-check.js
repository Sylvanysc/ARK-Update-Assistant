'use strict';
const fs=require('node:fs'),path=require('node:path');
const {guardPaths,moveBatch}=require('./guard');

// Check the packaged writer without a game installation, Steam or a network connection.
async function checkWriter(root=require('node:os').tmpdir()){
  const folder=fs.mkdtempSync(path.join(fs.realpathSync(root),'ark-writer-check-'));
  const a=path.join(folder,'source.bin'),b=path.join(folder,'result.bin');
  try{
    fs.writeFileSync(a,'ABCD',{flag:'wx'});
    const w=await guardPaths([a]);
    try{
      await w.truncate(a,6);
      await w.write(a,4,Buffer.from('EF'));
      await w.copyBatch(a,[{src:{offset:0},offset:2,len:2}]);
      await w.sync();
      w.check();
    }finally{await w.close();}
    await moveBatch([{source:a,destination:b}],()=>{});
    if(fs.readFileSync(b,'utf8')!=='ABABEF')throw Error('Writer output mismatch');
  }finally{
    for(const file of [a,b])fs.rmSync(file,{force:true});
    fs.rmdirSync(folder);
  }
}
module.exports={checkWriter};
