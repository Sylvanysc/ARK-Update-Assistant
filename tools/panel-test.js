'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {setTimeout:wait}=require('node:timers/promises');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {open}=require('../src/main'),{create}=require('../src/controller');
const {profile}=require('../src/profile');
const {launch}=require('../src/panel');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ark-panel-test-'));
const cwd=path.resolve('dist/panel-test');
async function test(){
 const db=profile(tmp);
 const c=create(db,'zh-CN'),s=c.state;
 const calls=[];
 const original=c.action;
 c.action=k=>{calls.push(k);if(k==='pause')s.paused=!s.paused;else original(k);};
 Object.assign(s,{phase:'ready',message:'已核对本机清单，准备下载缺失的数据块。',install:{capacity:5e11,free:1e11,size:1e11,volume:'D:',build:'1',target:'2',depots:[]},
  totals:{download:1024*1024*512,patch:1024,verify:1000},done:{download:0,patch:0,verify:0},prep:{}});
 const {url,server}=await open(c);
 const file=path.resolve(cwd,'ARK-Panel.exe');
 const child=spawn(file,[],{cwd,windowsHide:true,env:{...process.env,LOCALAPPDATA:tmp}});
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 child.stderr.pipe(process.stderr);
 child.stdin.on('error',()=>{});
 const send=cmd=>child.stdin.write(cmd+'\n');
 async function receive(){
  let timer;
  try {
   const {value,done}=await Promise.race([lines.next(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Host timeout')),20000)})]);
   if(done)throw Error('Host exited '+child.exitCode);
   return value;
  }finally{clearTimeout(timer);}
 }
 const cmd=async line=>{send('test '+line);return receive();};
 const js=async line=>{
  const out=await cmd(line);assert(out.startsWith('value '),out);
  return JSON.parse(out.slice(6));
 };
 const until=async line=>{
  for(let i=0;i<75;i++){if(await js(line))return;await wait(90);}
  assert.fail('Timed out '+line);
 };
 const layout=async mini=>{
  await wait(250);const line=await cmd('layout');
  assert.equal(line.split(' ')[3],mini?'True':'False',line);
  assert.equal(line.split(' ')[4],mini?'True':'False',line);
  return line.split(' ').slice(1,3);
 };
 try{
  send(url);send('zh');assert.equal(await receive(),'ready');
  assert(await js("document.getElementById('notice').open"));
  await js("$('reading').scrollTop=$('reading').scrollHeight;syncReading();$('understood').click()");
  await until("!$('notice').open");
  assert.equal(await js("$('map').options.length"),3);
  await js("$('map').value='1';$('map').dispatchEvent(new Event('change'))");
  await until("document.body.dataset.scene==='1'");
  await wait(400);
  assert.equal(await cmd('capture'),'captured');
  const bounds=await layout(false);
  await js("$('terminal').click()");
  await wait(1600);
  assert.match(await cmd('layout'),/True$/);
  const phase=await cmd('terminal');console.log('Live terminal:',phase);
  assert(!/missing|offline|断开|null/.test(phase));
  await js("$('backup').click()");
  assert(await js("!!$('restorePick')"));await js("close()");
  s.phase='download';s.busy=true;s.speed=1024*1024*24;s.done.download=s.totals.download/2;
  await until("$('main').textContent==='暂停下载'");
  await wait(550);
  assert.match(await cmd('terminal'),/增量下载/);
  await js("$('miniBtn').click()");
  await layout(true);
  assert.equal(await js("$('miniPercent').textContent"),'50%');
  assert(await js("$('miniRate').textContent.includes('24.0')"));
  assert(await js("document.body.scrollWidth<=innerWidth && document.body.scrollHeight<=innerHeight"));
  assert.equal(await cmd('capture'),'captured');
  await js("$('miniPause').click()");await until("$('miniPause').textContent==='继续下载'");
  await js("$('miniPause').click()");await until("$('miniPause').textContent==='暂停下载'");
  assert.equal(calls.filter(k=>k==='pause').length,2);
  for(const k of ['old','patch','verify']){
   s.phase=k;s.totals[k]=1000;s.done[k]=700;
   await until("updateMini.last==='"+k+"' && $('miniPercent').textContent==='70%' && $('miniPause').hidden");
  }
  await js("$('full').click()");assert.deepEqual(await layout(false),bounds);
  await js("$('miniBtn').click()");
  s.phase='review';
  await until("$('modal').open && !document.body.classList.contains('compact')");
  await layout(false);
  s.phase='finished';s.busy=false;
  await until("!$('modal').open");
  await js("$('miniBtn').click()");await layout(true);
  assert.equal(await js("$('miniPercent').textContent"),'100%');
  s.phase='error';
  await until("!document.body.classList.contains('compact')");
  await layout(false);
  assert.equal(await cmd('close'),'close');
  send('exit');
  await new Promise(resolve=>child.once('exit',resolve));
  assert.equal(child.exitCode,0);
  console.log('WebView2 native panel passed');
  for(const exe of [()=>path.resolve(cwd,'missing.exe'),()=>{throw Error('unavailable');}]){
    let launches=0;
    launch({url,server,controller:c,browser:()=>launches++,manual:()=>{},exe,timeout:500});
    await wait(650);assert.equal(launches,1);
  }
  console.log('Browser fallback passed');
 }finally{
  if(child.exitCode===null)child.kill();
  server.close();
 }
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
 fs.rmSync(tmp,{recursive:true,force:true,maxRetries:10,retryDelay:250});
});
