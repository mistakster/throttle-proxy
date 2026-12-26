const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { describe, it } = require('node:test');
const { root, listen } = require('./helpers');

const bin = path.join(root, 'bin/throttle-proxy');
const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', timeout: 5000 });

async function freePort() {
  const server = net.createServer();
  const port = await listen(server);

  server.close();

  return port;
}

async function start(t, ...args) {
  const child = spawn(process.execPath, [bin, '--verbose', ...args]);
  let log = '';

  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve, reject) => {
    child.once('exit', code => reject(new Error(`exited with ${code}: ${log}`)));
    child.stderr.on('data', data => {
      log += data;
      if (/ready/.test(log) && (args.includes('0') || /pac ready/.test(log))) resolve();
    });
  });

  return child;
}

const get = url => new Promise((resolve, reject) => {
  http.get(url, response => {
    let body = '';
    response.on('data', data => { body += data; });
    response.on('end', () => resolve({ status: response.statusCode, body }));
  }).on('error', reject);
});

describe('Command line', () => {
  it('should show the version', () => {
    assert.equal(run('--version').stdout.trim(), require(path.join(root, 'package.json')).version);
  });

  it('should list the options', () => {
    const { stdout, status } = run('--help');

    assert.equal(status, 0);
    for (const option of ['--port', '--incoming-speed', '--outgoing-speed', '--delay', '--pac-port', '--host', '--verbose']) {
      assert.ok(stdout.includes(option), option);
    }
  });

  it('should reject unknown options', () => {
    const { status, stderr } = run('--nope');

    assert.equal(status, 1);
    assert.match(stderr, /--nope/);
  });

  it('should serve the proxy auto-config file', async t => {
    const port = await freePort();
    const pacPort = await freePort();

    await start(t, `-p${port}`, `--pac-port=${pacPort}`);

    const { body } = await get(`http://127.0.0.1:${pacPort}/proxy.pac`);

    assert.ok(body.includes(`"SOCKS 127.0.0.1:${port}"`), body);
    assert.equal((await get(`http://127.0.0.1:${pacPort}/other`)).status, 404);
  });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    it(`should stop cleanly on ${signal}`, async t => {
      const child = await start(t, '--port', '0', '--pac-port', '0');

      child.kill(signal);

      assert.equal(await new Promise(resolve => child.on('exit', resolve)), 0);
    });
  }
});

describe('Module', () => {
  it('should work without options for speed', async t => {
    const server = require(path.join(root, 'lib/proxy'))({ port: 0 });

    t.after(() => server.close());
    await new Promise(resolve => server.on('listening', resolve));
  });

  it('should let the process exit after the server is closed', () => {
    const script = 'const s = require("./lib/proxy")({port: 0}); s.on("listening", () => s.close())';

    assert.equal(spawnSync(process.execPath, ['-e', script], { cwd: root, timeout: 5000 }).status, 0);
  });
});
