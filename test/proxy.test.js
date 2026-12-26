const assert = require('assert');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { test } = require('node:test');
const proxy = require('../lib/proxy');

const root = path.join(__dirname, '..');
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

/**
 * Downloads everything the origin sends, going through the proxy
 */
function download(proxyPort, originPort) {
  return new Promise((resolve, reject) => {
    const client = net.connect(proxyPort, '127.0.0.1', () => client.write(Buffer.from([5, 1, 0])));
    let step = 0;
    let received = Buffer.alloc(0);

    client.on('error', reject);
    client.on('close', () => resolve(received.toString()));
    client.on('data', data => {
      if (step === 0) {
        client.write(Buffer.from([5, 1, 0, 1, 127, 0, 0, 1, originPort >> 8, originPort & 255]));
      } else if (step > 1 || data.length > 10) {
        received = Buffer.concat([received, step === 1 ? data.slice(10) : data]);
      }
      step += 1;
    });
  });
}

test('should work as a module without speed options', { timeout: 5000 }, async t => {
  const origin = net.createServer(socket => socket.end('hello'));
  const originPort = await listen(origin);
  const server = proxy({ port: 0 });
  t.after(() => {
    server.close();
    origin.close();
  });
  await new Promise(resolve => server.once('listening', resolve));

  assert.strictEqual(await download(server.address().port, originPort), 'hello');
});

test('should let the process exit after the server is closed', () => {
  const script = 'const server = require("./lib/proxy")({port: 0}); server.on("listening", () => server.close())';
  const result = spawnSync(process.execPath, ['-e', script], { cwd: root, timeout: 5000 });

  assert.strictEqual(result.status, 0);
});

['SIGINT', 'SIGTERM'].forEach(signal => {
  test(`should stop cleanly on ${signal}`, { timeout: 5000 }, async t => {
    const child = spawn(process.execPath, ['bin/throttle-proxy', '--port', '0', '--pac-port', '0', '--verbose'], { cwd: root });
    t.after(() => child.kill('SIGKILL'));

    await new Promise(resolve => child.stderr.on('data', data => /ready/.test(data) && resolve()));
    child.kill(signal);

    const code = await new Promise(resolve => child.on('exit', resolve));

    assert.strictEqual(code, 0);
  });
});
