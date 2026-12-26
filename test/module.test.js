const assert = require('node:assert/strict');
const net = require('node:net');
const { spawnSync } = require('node:child_process');
const { describe, it } = require('node:test');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { packageRoot, createProxy, listen, startProxy, startUpstream, connectSocks5 } = require('./helpers');

describe('Module', () => {
  it('should start without speed options', async t => {
    const server = createProxy({ port: 0 });

    t.after(() => server.close());
    await once(server, 'listening');
  });

  it('should let the process exit after the server is closed', () => {
    const script = 'const s = require(".")({port: 0}); s.on("listening", () => s.close())';

    assert.equal(spawnSync(process.execPath, ['-e', script], { cwd: packageRoot, timeout: 5000 }).status, 0);
  });
});

describe('Module errors', () => {
  const run = script => spawnSync(process.execPath, ['-e', script], {
    cwd: packageRoot,
    encoding: 'utf8',
    timeout: 5000
  });
  const unavailable = 'require(".")({host: "192.0.2.1", port: 0})';

  it('should not fail silently when nobody listens for errors', () => {
    const { status, stderr } = run(unavailable);

    assert.equal(status, 1);
    assert.match(stderr, /EADDRNOTAVAIL/);
  });

  it('should leave the error to the listener of the user', () => {
    const { status, stdout } = run(`${unavailable}.once("error", err => console.log(err.code))`);

    assert.equal(status, 0);
    assert.equal(stdout, 'EADDRNOTAVAIL\n');
  });
});

describe('Module options', () => {
  it('should accept numbers given as strings', async t => {
    const server = await startProxy(t, { incomingSpeed: '100000' });
    const upstreamPort = await startUpstream(t, socket => socket.end(Buffer.alloc(50000)));
    const start = Date.now();

    await (await connectSocks5(t, server.address().port, upstreamPort)).readAll();

    assert.ok(Date.now() - start > 300);
  });

  it('should treat Infinity as no limit', async t => {
    const server = await startProxy(t, { incomingSpeed: Infinity });
    const upstreamPort = await startUpstream(t, socket => socket.end(Buffer.alloc(5e6)));
    const start = Date.now();
    const data = await (await connectSocks5(t, server.address().port, upstreamPort)).readAll();

    assert.equal(data.length, 5e6);
    assert.ok(Date.now() - start < 2000);
  });

  it('should reject a delay which a timer cannot keep', () => {
    for (const delay of ['soon', -1, Infinity, 2 ** 31]) {
      assert.throws(() => createProxy({ port: 0, delay }).close(), /delay/, String(delay));
    }
  });

  it('should treat an empty delay as none and accept a string', () => {
    for (const delay of [null, '', '100']) {
      createProxy({ port: 0, delay }).close();
    }
  });

  it('should reject a speed which is not a positive number', () => {
    for (const incomingSpeed of ['fast', 0, -1, null]) {
      assert.throws(() => createProxy({ port: 0, incomingSpeed }).close(), /incomingSpeed/, String(incomingSpeed));
    }
  });
});

describe('Listening address', () => {
  it('should listen on 127.0.0.1 by default', async t => {
    const server = await startProxy(t);

    assert.equal(server.address().address, '127.0.0.1');
  });

  it('should listen on the given host', async t => {
    const server = await startProxy(t, { host: '0.0.0.0' });

    assert.equal(server.address().address, '0.0.0.0');
  });

  it('should listen on 127.0.0.1 when the host is null or empty', async t => {
    for (const host of [null, '']) {
      const server = await startProxy(t, { host });

      assert.equal(server.address().address, '127.0.0.1');
    }
  });

  it('should stop retrying a busy port after close', async t => {
    const portHolder = net.createServer();
    const port = await listen(portHolder);
    const server = createProxy({ port });

    t.after(() => server.close());
    await once(server, 'error');
    server.close();
    await new Promise(resolve => portHolder.close(resolve));
    await sleep(1500);

    assert.equal(server.listening, false);
  });
});
