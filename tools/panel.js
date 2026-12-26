'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {hash}=require('node:crypto');
const version='1.0.4402.50';
const sdk='dist/webview-sdk';
const archive='dist/webview-sdk.zip';
const sum='ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b';
const files=['lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','build/native/x64/WebView2Loader.dll','LICENSE.txt','NOTICE.txt'];
function compile(test=false){
  const run=(cmd,args)=>execFileSync(cmd,args,{windowsHide:true,stdio:'inherit'});
  const dir='dist/'+(test?'panel-test':'panel');
  fs.mkdirSync(dir,{recursive:true});
  if(!fs.existsSync(archive)){
    run('curl.exe',['--fail','--location','--silent','--show-error','--retry','2',
      'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/'+version+'/microsoft.web.webview2.'+version+'.nupkg','-o',archive+'.part']);
    assert.equal(hash('sha256',fs.readFileSync(archive+'.part')),sum);
    fs.renameSync(archive+'.part',archive);
  }
  assert.equal(hash('sha256',fs.readFileSync(archive)),sum,'WebView2 SDK checksum');
  fs.mkdirSync(sdk,{recursive:true});
  run(path.join(process.env.SystemRoot,'System32','tar.exe'),['-xf',archive,'-C',sdk,...files]);
  const assets={};
  for(const f of files){
    const name=path.basename(f),to=path.join(dir,name);
    fs.copyFileSync(path.join(sdk,f),to);
    assets[name]=to;
  }
  const exe=path.join(dir,'ARK-Panel.exe');
  run(path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
    ['/nologo','/codepage:65001','/target:winexe','/platform:x64','/optimize+',...(test?['/define:PANEL_TEST']:[]),
     '/reference:'+assets['Microsoft.Web.WebView2.Core.dll'],'/reference:'+assets['Microsoft.Web.WebView2.WinForms.dll'],'/out:'+exe,path.resolve('src/Panel.cs')]);
  assets['ARK-Panel.exe']=exe;
  return assets;
}
if(require.main===module)compile(process.argv.includes('--test'));
module.exports={compile};
