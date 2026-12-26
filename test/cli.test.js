const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { describe, it } = require('node:test');
const { packageRoot, listen, openClient } = require('./helpers');

const binPath = path.join(packageRoot, 'bin/throttle-proxy');
const runCli = (...args) => spawnSync(process.execPath, [binPath, ...args], { encoding: 'utf8', timeout: 5000 });

async function freePort() {
  const server = net.createServer();
  const port = await listen(server);

  server.close();

  return port;
}

async function startCli(t, ...args) {
  const child = spawn(process.execPath, [binPath, '--verbose', ...args]);
  let output = '';

  const withoutPacServer = args.join(' ').includes('--pac-port 0');

  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve, reject) => {
    child.once('exit', code => reject(new Error(`exited with ${code}: ${output}`)));
    child.stderr.on('data', data => {
      output += data;
      if (/server ready/.test(output) && (withoutPacServer || /pac ready/.test(output))) resolve();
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
    assert.equal(runCli('--version').stdout.trim(), require(path.join(packageRoot, 'package.json')).version);
  });

  it('should list the options', () => {
    const { stdout, status } = runCli('--help');

    assert.equal(status, 0);
    for (const option of ['--port', '--incoming-speed', '--outgoing-speed', '--delay', '--latency', '--pac-port', '--host', '--verbose']) {
      assert.ok(stdout.includes(option), option);
    }
  });

  it('should serve the PAC file and answer 404 elsewhere', async t => {
    const port = await freePort();
    const pacPort = await freePort();

    await startCli(t, `-p${port}`, `--pac-port=${pacPort}`);

    const { body } = await get(`http://127.0.0.1:${pacPort}/proxy.pac`);

    assert.ok(body.includes(`"SOCKS 127.0.0.1:${port}"`), body);
    assert.equal((await get(`http://127.0.0.1:${pacPort}/other`)).status, 404);
  });

  it('should put the assigned port into the PAC file with --port 0', async t => {
    const pacPort = await freePort();

    await startCli(t, '--port', '0', `--pac-port=${pacPort}`);

    const { body } = await get(`http://127.0.0.1:${pacPort}/proxy.pac`);
    const port = Number(body.match(/SOCKS 127\.0\.0\.1:(\d+)/)[1]);

    assert.notEqual(port, 0);

    const client = await openClient(t, port);

    client.send([5, 1, 0]);
    assert.deepEqual([...await client.read(2)], [5, 0]);
  });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    it(`should stop cleanly on ${signal}`, async t => {
      const child = await startCli(t, '--port', '0', '--pac-port', '0');

      child.kill(signal);

      assert.equal(await new Promise(resolve => child.on('exit', resolve)), 0);
    });
  }
});

describe('Command line errors', () => {
  it('should reject unknown options', () => {
    const { status, stderr } = runCli('--nope');

    assert.equal(status, 1);
    assert.match(stderr, /--nope/);
  });

  for (const args of [['-s', '50k'], ['-s=5000'], ['--outgoing-speed', '0'], ['-d', 'abc'], ['-p', '99999'], ['-d', '2147483648'], ['--latency', 'abc']]) {
    it(`should reject ${args.join(' ')}`, () => {
      const { status, stderr } = runCli(...args);

      assert.equal(status, 1);
      assert.match(stderr, /^throttle-proxy: /);
    });
  }

  it('should exit with an error when it cannot listen on the address', () => {
    const { status, stderr } = runCli('--host', '192.0.2.1', '--port', '0', '--pac-port', '0');

    assert.equal(status, 1);
    assert.match(stderr, /192\.0\.2\.1/);
  });
});
