const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { describe, it } = require('node:test');
const { root, proxy, once, listen, startProxy, startOrigin, connect5, address, port16 } = require('./helpers');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const connections = server => new Promise(resolve => server.getConnections((_, count) => resolve(count)));

describe('Clients which give up', () => {
  it('should not crash the proxy while it connects', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, socket => socket.end());
    const request = Buffer.from([5, 1, 0, 5, 1, 0, ...address.ipv4('127.0.0.1'), ...port16(port)]);

    for (let batch = 0; batch < 100; batch += 1) {
      await Promise.all(Array.from({ length: 10 }, () => new Promise(resolve => {
        const socket = net.connect(server.address().port, '127.0.0.1', () => socket.write(request));

        socket.on('error', () => {});
        socket.on('close', resolve);
        socket.once('data', () => socket.resetAndDestroy());
      })));
    }
  });

  for (const delay of [0, 100]) {
    it(`should not keep connections closed without a request (delay ${delay})`, async t => {
      const server = await startProxy(t, { delay });
      const clients = Array.from({ length: 50 }, () => {
        const socket = net.connect(server.address().port, '127.0.0.1', () => socket.end());

        socket.on('error', () => {});
        socket.resume();

        return socket;
      });

      t.after(() => clients.forEach(socket => socket.destroy()));
      await sleep(500);

      assert.equal(await connections(server), 0);
    });
  }
});

describe('Sharing the limit', () => {
  const bulk = socket => socket.end(Buffer.alloc(10e6));

  it('should not spend time on aborted transfers', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const port = await startOrigin(t, bulk);

    const clients = [];

    for (let i = 0; i < 40; i += 1) {
      clients.push(await connect5(t, server.address().port, port));
      clients[i].socket.resume();
    }

    await sleep(100);
    clients.forEach(c => c.socket.destroy());
    await sleep(100);

    const start = Date.now();

    await (await connect5(t, server.address().port, port)).read(1);

    assert.ok(Date.now() - start < 500, `waited ${Date.now() - start} ms`);
  });

  it('should let small messages through during bulk downloads', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const port = await startOrigin(t, bulk);
    const echo = await startOrigin(t, socket => socket.pipe(socket));

    for (let i = 0; i < 5; i += 1) {
      (await connect5(t, server.address().port, port)).socket.resume();
    }

    await sleep(300);

    const c = await connect5(t, server.address().port, echo);
    const start = Date.now();

    c.socket.write('x');
    await c.read(1);

    assert.ok(Date.now() - start < 250, `waited ${Date.now() - start} ms`);
  });
});

describe('Broken upstream', () => {
  it('should not make a cut response look complete', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const port = await startOrigin(t, socket => {
      socket.write(Buffer.alloc(100000));
      setTimeout(() => socket.resetAndDestroy(), 200);
    });
    const c = await connect5(t, server.address().port, port);
    let failed = false;

    c.socket.on('error', () => { failed = true; });

    const { length } = await c.readAll();

    await sleep(100);
    assert.ok(length === 100000 || failed, `a regular end after ${length} bytes`);
  });
});

describe('Module options', () => {
  it('should accept numbers given as strings', async t => {
    const server = await startProxy(t, { incomingSpeed: '100000' });
    const port = await startOrigin(t, socket => socket.end(Buffer.alloc(50000)));
    const start = Date.now();

    await (await connect5(t, server.address().port, port)).readAll();

    assert.ok(Date.now() - start > 300);
  });

  it('should treat Infinity as no limit', async t => {
    const server = await startProxy(t, { incomingSpeed: Infinity });
    const port = await startOrigin(t, socket => socket.end(Buffer.alloc(5e6)));
    const start = Date.now();
    const data = await (await connect5(t, server.address().port, port)).readAll();

    assert.equal(data.length, 5e6);
    assert.ok(Date.now() - start < 2000);
  });

  it('should reject a speed which is not a positive number', () => {
    for (const incomingSpeed of ['fast', 0, -1, null]) {
      assert.throws(() => proxy({ port: 0, incomingSpeed }).close(), /incomingSpeed/, String(incomingSpeed));
    }
  });

  it('should not listen on all interfaces for an empty host', async t => {
    for (const host of [null, '']) {
      const server = await startProxy(t, { host });

      assert.equal(server.address().address, '127.0.0.1');
    }
  });

  it('should not start again after close', async t => {
    const busy = net.createServer();
    const port = await listen(busy);
    const server = proxy({ port });

    t.after(() => server.close());
    await once(server, 'error');
    server.close();
    await new Promise(resolve => busy.close(resolve));
    await sleep(1500);

    assert.equal(server.listening, false);
  });
});

describe('Command line errors', () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(root, 'bin/throttle-proxy'), ...args], {
    encoding: 'utf8',
    timeout: 3000
  });

  for (const args of [['-s', '50k'], ['-s=5000'], ['--outgoing-speed', '0'], ['-d', 'abc'], ['-p', '99999']]) {
    it(`should reject ${args.join(' ')}`, () => {
      const { status, stderr } = run(...args);

      assert.equal(status, 1);
      assert.match(stderr, /^throttle-proxy: /);
    });
  }

  it('should stop when it cannot listen on the address', () => {
    const { status, stderr } = run('--host', '192.0.2.1', '--port', '0', '--pac-port', '0');

    assert.equal(status, 1);
    assert.match(stderr, /192\.0\.2\.1/);
  });
});

describe('Auto-config and logging', () => {
  it('should not copy a strange Host header into the script', async t => {
    const server = require(path.join(root, 'lib/proxy-auto-config'))({ host: '127.0.0.1', port: 1080, pacPort: 0 });

    t.after(() => server.close());
    await once(server, 'listening');

    const body = await new Promise(resolve => http.get({
      port: server.address().port,
      path: '/proxy.pac',
      headers: { host: 'x";return"DIRECT' }
    }, response => {
      let text = '';

      response.on('data', data => { text += data; }).on('end', () => resolve(text));
    }));

    assert.ok(body.includes('return "SOCKS 127.0.0.1:1080";'), body);
  });

  for (const [value, expected] of [['*', true], ['throttle-proxy:*', true], ['throttle-proxy:pac', false], ['other', false]]) {
    it(`should follow DEBUG=${value}`, () => {
      const { stderr } = spawnSync(process.execPath, ['-e', 'require("./lib/log")("server")("seen")'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, DEBUG: value }
      });

      assert.equal(stderr.includes('seen'), expected);
    });
  }
});
