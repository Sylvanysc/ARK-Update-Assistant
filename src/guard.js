'use strict';
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {plainExact,confined,check}=require('./local');
const host=require('./writer');
const errors={
  2:'无法独占更新文件。请关闭占用该文件的程序，再重新检测。已校验的下载会保留。',
  3:'更新文件只读或没有写入权限。请检查所列文件的属性和修改权限后重新检测。',
  4:'写入进程启动失败或未能及时响应。请检查系统拦截记录后重新检测。已校验的下载会保留。',
  5:'写入进程中断或磁盘操作超时。请检查磁盘状态，重新检测以恢复更新。',
  6:'更新文件已发生变化或文件位置异常。请重新检测。',
  7:'游戏盘空间不足，请释放空间后重新检测。'
};
function problem(status,file){
  return Object.assign(Error(errors[status]),{code:status===7?'ARK-2001':'ARK-400'+status,
    writeFile:file?path.basename(file):undefined});
}
function disconnected(status=5){
  return Object.assign(problem(status),{writerLost:status===5});
}
function header(id,pos,len){
  const b=Buffer.alloc(16);
  b.writeInt32LE(id);
  b.writeBigInt64LE(BigInt(pos),4);
  b.writeInt32LE(len,12);
  return b;
}
function list(names,move){
  const count=Buffer.alloc(4),out=[count];
  count.writeInt32LE(move?-names.length:names.length);
  for(const name of names){
    const bytes=Buffer.from(name),n=Buffer.alloc(4);
    n.writeInt32LE(bytes.length);
    out.push(n,bytes);
  }
  return Buffer.concat(out);
}
// One outstanding request. Never replay an operation whose acknowledgement was lost.
function session(names){
  let child;
  try{child=host.launch();}catch{throw problem(4);}
  let lost=false,pending,partial;
  const closed=new Promise(resolve=>child.once('close',resolve));
  function abort(){
    lost=true;
    pending?.();
    if(child.exitCode===null && !child.killed)child.kill();
  }
  child.on('error',abort);
  child.stdin.on('error',abort);
  child.stdout.on('error',abort);
  child.once('close',()=>{lost=true;pending?.();});
  child.stdout.on('data',b=>{
    if(!pending)return abort();
    if(partial)b=Buffer.concat([partial,b]);
    if(b.length<5){partial=b;return;}
    partial=null;
    if(b.length!==5)return abort();
    pending(b[0],b.readInt32LE(1));
  });
  const alive=()=>!lost && child.exitCode===null && !child.killed;
  function exchange(head,body,timeout=120000,fallback=5){
    return new Promise((resolve,reject)=>{
      if(!alive())throw disconnected(fallback);
      if(pending)throw problem(fallback);
      const timer=setTimeout(abort,timeout);
      pending=(status,id)=>{
        clearTimeout(timer);pending=null;
        if(status===1)resolve();
        else if(status===undefined)reject(disconnected(fallback));
        else reject(problem(Object.hasOwn(errors,status)?status:fallback,names[id]));
      };
      try{
        if(head)child.stdin.write(head);
        if(Array.isArray(body))for(const part of body)child.stdin.write(part);
        else if(body)child.stdin.write(body);
      }catch{abort();}
    });
  }
  async function close(force=false){
    if(force)abort();
    else if(alive() && !child.stdin.destroyed)child.stdin.end(header(0,0,-3));
    const timer=setTimeout(abort,5000);
    try{await closed;}finally{clearTimeout(timer);}
  }
  return {alive,exchange,close,abort};
}

async function start(names,packet,opts,move=false){
  let failures=0,backoff=350,deadline;
  for(;;){
    let worker,poll;
    await opts.gate?.();
    try{
      worker=session(names);
      if(opts.cancelled)poll=setInterval(()=>{if(opts.cancelled())worker.abort();},150);
      await worker.exchange(null,null,opts.startupMs??8000,4);
      if(!move)await worker.exchange(packet,null,30000,4);
      return worker;
    }catch(e){
      await worker?.close(true);
      await opts.gate?.();
      let pause;
      if(e.code==='ARK-4002' && opts.retryMs>0){
        deadline??=Date.now()+opts.retryMs;
        pause=Math.min(backoff,deadline-Date.now());
        if(pause<=0)throw e;
        backoff=Math.min(4000,backoff*2);
      }else if(e.code==='ARK-4004' && failures++===0)pause=300;
      else throw e;
      opts.onRetry?.(e);
      for(let left=pause;left>0;left-=200){
        await delay(Math.min(200,left));
        await opts.gate?.();
      }
      opts.recheck?.();
    }finally{clearInterval(poll);}
  }
}
async function moveBatch(moves,checkIdle){
  if(!moves.length)return;
  const names=moves.flatMap(m=>[m.source,m.destination]);
  const worker=await start(names,null,{},true);
  try{
    checkIdle();
    await worker.exchange(list(names,true));
  }finally{await worker.close();}
}
async function guardFiles(g,jobs,options){
  const names=jobs.flatMap(j=>j.plan.files.map(f=>confined(g.root,f.filename)));
  if(!names.length && jobs.some(j=>j.layout?.length))
    return {check(){},async sync(){},async close(){}};
  return guardPaths(names,g.root,options);
}
async function guardPaths(names,base,options={}){
  const index=new Map(names.map((p,i)=>[p.toLowerCase(),i]));
  if(index.size!==names.length || !names.length)throw problem(6);
  const snapshot=names.map(p=>plainExact(p));
  function unchanged(beforeWrite){
    names.forEach((p,i)=>{
      let st;
      try{st=plainExact(p);}catch{throw problem(6,p);}
      const old=snapshot[i];
      if(st.dev!==old.dev || st.ino!==old.ino || beforeWrite &&
          (st.size!==old.size || st.mtimeNs!==old.mtimeNs || st.ctimeNs!==old.ctimeNs || st.birthtimeNs!==old.birthtimeNs))
        throw problem(6,p);
    });
  }
  const worker=await start(names,list(names,false),{...options,recheck(){
    options.recheck?.();
    unchanged(true);
  }});
  try{unchanged(true);}catch(e){await worker.close();throw e;}
  function validate(){
    if(!worker.alive())throw disconnected();
    unchanged(false);
  }
  const id=name=>{
    const i=index.get((base?confined(base,name):name).toLowerCase());
    if(i===undefined)throw problem(6);
    return i;
  };
  const exchange=worker.exchange;
  return {
    check: validate,
    truncate: (name, size) => exchange(header(id(name), size, -1)),
    write(name,offset,buf) {
      const size=Array.isArray(buf)?buf.reduce((n,b)=>n+b.length,0):buf.length;
      check(size>0 && size<=16*1024**2,errors[5],'ARK-4005');
      return exchange(header(id(name),offset,size),buf);
    },
    copyBatch(name, ops) {
      check(ops.length>0 && ops.length<=16, errors[5],'ARK-4005');
      const first=ops[0], stride=first.src.offset>first.offset ? first.len : -first.len;
      const contiguous=ops.length>1 && ops.every((o,i)=>o.len===first.len &&
        o.src.offset===first.src.offset+i*stride && o.offset===first.offset+i*stride);
      const runs=contiguous?[stride>0?first:ops.at(-1)]:ops;
      const command = Buffer.alloc(16 + 20*runs.length);
      header(id(name), ops.length, contiguous?-5:-4).copy(command);
      for(const [i,o] of runs.entries()){
        command.writeBigInt64LE(BigInt(o.src.offset),16+20*i);
        command.writeBigInt64LE(BigInt(o.offset),24+20*i);
        command.writeInt32LE(o.len,32+20*i);
      }
      return exchange(command);
    },
    sync: () => exchange(header(0, 0, -2)),
    close: worker.close
  };
}
module.exports={guardFiles,guardPaths,moveBatch};
