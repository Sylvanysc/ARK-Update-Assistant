'use strict';
const path=require('node:path'),sea=require('node:sea');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {materialize}=require('./host');
const names=['ARK-Panel.exe','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','NOTICE.txt','LICENSE.txt'];
function executable(){
  if(!sea.isSea())return path.resolve(__dirname,'../dist/panel/ARK-Panel.exe');
  return materialize('Panel',names);
}
function launch({url,controller,server,browser,manual,exe=executable,timeout=24000}){
  let child,ready=false,closed=false,opened=false,watch;
  const tell=line=>{if(child?.stdin.writable)child.stdin.write(line+'\n');};
  const stop=()=>{closed=true;clearTimeout(watch);tell('exit');};
  const fallback=()=>{
    if(closed)return;
    stop();
    if(!opened||controller.state.busy)browser();
  };
  try{
    const file=exe();
    child=spawn(file,[],{cwd:path.dirname(file),windowsHide:false,stdio:['pipe','pipe','ignore']});
  }catch{fallback();return;}
  watch=setTimeout(fallback,timeout);
  child.stdin.on('error',fallback);
  child.once('error',fallback);
  child.once('exit',fallback);
  server.once('close',stop);
  createInterface({input:child.stdout}).on('line',line=>{
    if(closed)return;
    if(line==='ready'){ready=true;clearTimeout(watch);}
    if(line==='opened')opened=true;
    if(line==='manual')manual();
    if(line==='close'){
      if(controller.state.busy){tell('busy');return;}
      stop();
      if(!opened)server.close();
    }
  });
  tell(url);tell(controller.state.language);
  return {auth(active){if(ready&&!closed)tell(active?'prompt':'resume');},stop};
}
module.exports={launch,executable};
