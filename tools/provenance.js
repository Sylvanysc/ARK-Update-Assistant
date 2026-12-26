'use strict';
// An unsigned local inventory. This is not a signed CI or publisher attestation.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { version } = require('../package.json');
const hash = file => crypto.hash('sha256',fs.readFileSync(file));
const git = (...args) => execFileSync('git',args,{encoding:'utf8',windowsHide:true}).trim();
function inputs() {
  const entries = ['package.json','package-lock.json','LICENSE','docs/QuickStart.en.txt','docs/QuickStart.txt'];
  for (const dir of ['src','web','tools','tests']) {
    for (const f of fs.readdirSync(dir,{recursive:true}))
      if (/\.(?:js|ps1|html|css|svg|png|cs)$/.test(f)) entries.push(dir+'/'+f.replaceAll('\\','/'));
  }
  return {
    version, sourceCommit:git('rev-parse','HEAD'), modified:!!git('status','--porcelain'),
    node:process.version, runtimeSHA256:hash(process.execPath), platform:process.platform+'-'+process.arch,
    inputs:Object.fromEntries(entries.sort().map(f=>[f,hash(f)])),
  };
}
function record(exe,before,signer,local) {
  const current=inputs();
  assert.deepEqual(current,before,'Inputs changed during build');
  const build={...current, created:new Date().toISOString(), signer:signer || null,
    exeSHA256:hash(exe), bundleSHA256:hash('dist/app.cjs'), blobSHA256:hash('dist/ark.blob')};
  if (local) build.testCertificateSHA256=hash(path.join(path.dirname(exe),'test-signer.cer'));
  fs.writeFileSync(path.join(path.dirname(exe),'build.json'),JSON.stringify(build,null,2)+'\n');
}
function verify(dir,create) {
  const read = name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
  const build=read('build.json'), current=inputs();
  for(const [key,value] of Object.entries(current)) assert.deepEqual(build[key],value,'Rebuild required: '+key);
  const exe='ARK-Update-Assistant.exe', zip='ARK-Update-Assistant-v'+version+'-win-x64.zip';
  const artifacts=Object.fromEntries([exe,zip,'SHA256SUMS.txt'].map(f=>[f,hash(path.join(dir,f))]));
  assert.equal(artifacts[exe],build.exeSHA256);
  if (build.testCertificateSHA256) assert.equal(hash(path.join(dir,'test-signer.cer')),build.testCertificateSHA256);
  assert.equal(fs.readFileSync(path.join(dir,'SHA256SUMS.txt'),'ascii').trim(),artifacts[zip]+'  '+zip);
  const file=path.join(dir,'provenance.json');
  if(create) {
    const audit=read('audit.json');
    assert.equal(audit.metadata.vulnerabilities.total,0);
    fs.writeFileSync(file,JSON.stringify({kind:'local-unsigned-inventory',build,artifacts,
      audit:{registry:'https://registry.npmjs.org',checked:new Date().toISOString(),...audit.metadata}},null,2)+'\n');
  }
  const proof=read('provenance.json');
  assert.deepEqual(proof.build,build);
  assert.deepEqual(proof.artifacts,artifacts);
  assert.equal(proof.audit.vulnerabilities.total,0);
  console.log('Local build inputs and artifacts verified:',version);
}
if(require.main===module)verify(process.argv[2],process.argv[3]==='--record');
module.exports={inputs,record};
