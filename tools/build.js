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
  fs.mkdirSync('dist', { recursive: true });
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
  assert(!body.includes('/system.pem') && body.includes(pem.split('\n')[0].trim()));
  fs.writeFileSync('dist/inputs.json', JSON.stringify(Object.keys(result.metafile.inputs)));
  const assets = Object.fromEntries(
    ['index.html', 'style.css', 'i18n.js', 'app.js', 'island.svg',
      'terminal.html', 'terminal.js', 'terminal.css'].map((k) => [k, 'web/' + k]),
  );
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
  // The packaged app is unsigned. The Node.js signature covers only the original runtime.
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
  fs.renameSync(exe, output);
  console.log('Built', path.resolve(output));
}
pack().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
