'use strict';
// Bundling approach adapted from Swintec/steam-inplace-patcher (ISC).
const fs = require('fs'),
  path = require('path'),
  { execFileSync } = require('child_process');
const { build } = require('esbuild');
const assert = require('assert/strict');
async function pack() {
  assert(
    process.platform === 'win32' && process.arch === 'x64' && process.versions.node.startsWith('24.'),
    'Use Windows x64 and Node.js 24 LTS',
  );
  assert.equal(process.versions.node, require('../package.json').engines.node);
  const runtimeHash = require('node:crypto').hash('sha256', fs.readFileSync(process.execPath));
  assert.equal(runtimeHash, '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
    'Unexpected Node.js binary. Use the official pinned Windows x64 distribution.');
  fs.mkdirSync('dist', { recursive: true });
  const provenance = require('./provenance');
  const before = provenance.inputs();
  const pem = fs.readFileSync('node_modules/@doctormckay/steam-crypto/system.pem', 'utf8');
  const result = await build({
    entryPoints: ['src/main.js'],
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile: 'dist/app.cjs',
    metafile: true,
    plugins: [
      {
        name: 'portable',
        setup(b) {
          // Do not ship any enabled debug transport, even under DEBUG=*.
          b.onResolve({ filter: /^debug$/ }, () => ({ path: 'silent', namespace: 'private' }));
          b.onLoad({ filter: /.*/, namespace: 'private' }, () => ({
            loader: 'js',
            contents: 'function noop(){};noop.extend=()=>noop;noop.enabled=false;module.exports=()=>noop;',
          }));
          b.onLoad({ filter: /steam-session[\\/]dist[\\/]LoginSession\.js$/ }, ({path}) => ({
            loader: 'js',
            contents: fs.readFileSync(path, 'utf8').replace(/^\s*this\.emit\('debug', [^\n]+?\);[ \t]*\r?$/gm, ''),
          }));
          // bytebuffer 5.x mixes numeric allocation and input conversion.
          // Only rewrite the known call forms and reject new ones on upgrades.
          b.onLoad({ filter: /bytebuffer[\\/]dist[\\/]bytebuffer-node\.js$/ }, ({path}) => {
            const contents = fs.readFileSync(path,'utf8')
              .replaceAll('new Buffer(str,', 'Buffer.from(str,')
              .replaceAll('new Buffer(buffer)', 'Buffer.from(buffer)')
              .replace(/new Buffer\((0|capacity|len|limit - offset|buffer\.(?:byteLength|length)|this\.buffer\.length(?: \+ diff)?)\)/g, 'Buffer.alloc($1)');
            assert(!contents.includes('new Buffer('));
            return { loader:'js', contents };
          });
          b.onLoad({ filter: /cdn_compression\.js$/ }, (a) => ({
            loader: 'js',
            contents: fs
              .readFileSync(a.path, 'utf8')
              .replace(
                "requireWithFallback('lzma-native', 'lzma')",
                "require('lzma/src/lzma_worker.js').LZMA_WORKER",
              ),
          }));
          b.onLoad({ filter: /steam-crypto[\\/]index\.js$/ }, (a) => ({
            loader: 'js',
            contents: fs
              .readFileSync(a.path, 'utf8')
              .replace(
                "require('fs').readFileSync(__dirname + '/system.pem')",
                'Buffer.from(' + JSON.stringify(pem) + ')',
              ),
          }));
        },
      },
    ],
  });
  const body = fs.readFileSync('dist/app.cjs', 'utf8');
  assert(!/poll response|submitting steam guard code|start qr session response/i.test(body),
    'Login debug output found in the bundle');
  assert(Object.keys(result.metafile.inputs).includes('private:silent'));
  assert(!body.includes('/system.pem') && body.includes(pem.split('\n')[0].trim()));
  fs.writeFileSync('dist/inputs.json', JSON.stringify(Object.keys(result.metafile.inputs)));
  const assets = Object.fromEntries(
    ['index.html', 'style.css', 'i18n.js', 'app.js', 'island.svg', 'themes.css', 'themes.js', 'scorched.png',
      'terminal.html', 'terminal.js', 'terminal.css'].map((k) => [k, 'web/' + k]),
  );
  Object.assign(assets,require('./panel').compile());
  assets['ARK-Writer.exe']=require('./writer').compile(true);
  fs.writeFileSync(
    'dist/sea.json',
    JSON.stringify({
      main: 'dist/app.cjs',
      output: 'dist/ark.blob',
      disableExperimentalSEAWarning: true,
      assets,
    }),
  );
  execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea.json'], { stdio: 'inherit' });
  const output = process.argv.includes('--versioned')
    ? 'dist/v' + require('../package.json').version + '/ARK-Update-Assistant.exe'
    : 'dist/ARK-Update-Assistant.exe';
  fs.mkdirSync(path.dirname(output), {recursive:true});
  const exe = 'dist/build-' + process.pid + '.exe';
  fs.copyFileSync(process.execPath, exe);
  // The original Node.js signature cannot cover a new SEA payload.
  const sdk = path.join(process.env['ProgramFiles(x86)'], 'Windows Kits', '10', 'bin');
  const signTool =
    process.env.SIGNTOOL ||
    (fs.existsSync(sdk) &&
      fs
        .readdirSync(sdk)
        .sort()
        .reverse()
        .map((v) => path.join(sdk, v, 'x64', 'signtool.exe'))
        .find((p) => fs.existsSync(p)));
  assert(signTool, 'Install the Windows 10/11 SDK signing tools or set SIGNTOOL.');
  // Windows can hold a sharing lock briefly after copying the runtime.
  for (let attempt = 0; ; attempt++) {
    try {
      execFileSync(signTool, ['remove', '/s', exe], { encoding: 'utf8', stdio: 'pipe' });
      break;
    } catch (err) {
      if (attempt >= 4 || !/0x00000020/i.test(err.stdout + err.stderr)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  execFileSync(
    process.execPath,
    [
      require.resolve('postject/dist/cli.js'),
      exe,
      'NODE_SEA_BLOB',
      'dist/ark.blob',
      '--sentinel-fuse',
      'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    ],
    { stdio: 'inherit' },
  );
  let signer = process.env.ARK_SIGN_THUMBPRINT;
  const local = process.argv.includes('--local-test-sign');
  if (local) {
    assert(!signer && process.argv.includes('--versioned'), 'Choose one signing mode and versioned output.');
    const ps = path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const cert = path.resolve(path.dirname(output),'test-signer.cer');
    // PowerShell 7 module paths are incompatible with Windows PowerShell 5.1.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase() !== 'psmodulepath'));
    const invoke = (name,extra=[]) => execFileSync(ps,[
      '-NoProfile','-NonInteractive','-File',path.resolve('tools/'+name+'.ps1'),
      '-Exe',path.resolve(exe),'-PublicCert',cert,...extra,
    ],{env,windowsHide:true,encoding:'utf8'}).trim();
    signer = invoke('sign-local',['-SignTool',signTool]).split(/\r?\n/).at(-1);
    assert(/^[0-9a-f]{40}$/i.test(signer));
    console.log(invoke('verify-local'));
  } else if (signer) {
    assert(/^[a-f0-9]{40}$/i.test(signer), 'Expected a certificate thumbprint');
    const timestamp = new URL(process.env.ARK_TIMESTAMP_URL);
    assert.equal(timestamp.protocol, 'https:');
    assert(!timestamp.username && !timestamp.password);
    execFileSync(signTool, ['sign','/sha1',signer,'/fd','SHA256','/tr',timestamp.href,'/td','SHA256',exe],
      { stdio: 'inherit' });
    execFileSync(signTool, ['verify','/pa','/all','/tw',exe], { stdio: 'inherit' });
  }
  fs.renameSync(exe, output);
  provenance.record(output,before,signer,local);
  console.log('Built', path.resolve(output));
}
pack().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
