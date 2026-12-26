const assert = require('node:assert/strict');
const path = require('node:path');
const { describe, it } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { packageRoot, startProxy, startUpstream, connectSocks5 } = require('./helpers');

const SpeedLimiter = require(path.join(packageRoot, 'lib/proxy/speed-limiter'));

const sendBulk = socket => socket.end(Buffer.alloc(10e6));

describe('Speed', () => {
  const size = 150000;
  const sendPayload = socket => socket.end(Buffer.alloc(size));

  async function measureDownload(t, clientCount, options) {
    const server = await startProxy(t, options);
    const upstreamPort = await startUpstream(t, sendPayload);
    const start = Date.now();
    const received = await Promise.all(Array.from({ length: clientCount }, async () => (
      (await (await connectSocks5(t, server.address().port, upstreamPort)).readAll()).length
    )));

    assert.deepEqual(received, Array(clientCount).fill(size));

    return (Date.now() - start) / 1000;
  }

  it('should limit the download speed', async t => {
    const seconds = await measureDownload(t, 1, { incomingSpeed: 100000 });

    assert.ok(seconds > 1.2 && seconds < 3, `took ${seconds}s`);
  });

  it('should share the limit between clients', async t => {
    const seconds = await measureDownload(t, 3, { incomingSpeed: 300000 });

    assert.ok(seconds > 1.2 && seconds < 3, `took ${seconds}s`);
  });

  it('should limit the upload speed', async t => {
    const server = await startProxy(t, { outgoingSpeed: 100000 });
    let resolveUploaded;
    const uploaded = new Promise(resolve => { resolveUploaded = resolve; });
    let received = 0;
    const upstreamPort = await startUpstream(t, socket => socket.on('data', chunk => {
      received += chunk.length;
      if (received === size) resolveUploaded();
    }));
    const client = await connectSocks5(t, server.address().port, upstreamPort);
    const start = Date.now();

    client.socket.write(Buffer.alloc(size));
    await uploaded;

    const seconds = (Date.now() - start) / 1000;

    assert.ok(seconds > 1.2 && seconds < 3, `took ${seconds}s`);
  });
});

describe('Small messages', () => {
  async function openChat(t, server, echoPort) {
    const client = await connectSocks5(t, server.address().port, echoPort);

    return async size => {
      client.socket.write(Buffer.alloc(size));
      await client.read(size);
    };
  }

  it('should not wait behind downloads on an established connection', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const bulkPort = await startUpstream(t, sendBulk);
    const echoPort = await startUpstream(t, socket => socket.pipe(socket));
    const exchange = await openChat(t, server, echoPort);

    await exchange(100);
    for (let i = 0; i < 10; i += 1) {
      (await connectSocks5(t, server.address().port, bulkPort)).socket.resume();
    }
    await sleep(300);

    const waits = [];

    for (let i = 0; i < 9; i += 1) {
      const start = Date.now();

      await exchange(100);
      waits.push(Date.now() - start);
      await sleep(73);
    }

    waits.sort((a, b) => a - b);
    assert.ok(waits[4] < 60, `waited ${waits.join(', ')} ms`);
  });

  it('should leave downloads at least half of the speed', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const bulkPort = await startUpstream(t, sendBulk);
    const echoPort = await startUpstream(t, socket => socket.pipe(socket));
    let done = false;
    let downloaded = 0;

    t.after(() => { done = true; });
    for (let i = 0; i < 40; i += 1) {
      const exchange = await openChat(t, server, echoPort);

      (async () => {
        while (!done) await exchange(1000);
      })();
    }

    (await connectSocks5(t, server.address().port, bulkPort)).socket.on('data', data => { downloaded += data.length; });
    await sleep(500);

    const before = downloaded;

    await sleep(2000);
    assert.ok(downloaded - before > 80000, `${downloaded - before} bytes in 2 s`);
  });

  // the sizes which a client reads depend on the system, so look at what the limiter passes on
  it('should be sent in pieces which fit a packet', async t => {
    const throttle = new SpeedLimiter(100000).createThrottle();
    const sizes = [];

    t.after(() => throttle.destroy());
    throttle.on('data', data => sizes.push(data.length));
    throttle.write(Buffer.alloc(5000));
    await sleep(100);

    assert.deepEqual(sizes, [1448, 1448, 1448, 656]);
  });
});

describe('Sharing the limit', () => {
  it('should not spend the speed limit on aborted transfers', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const upstreamPort = await startUpstream(t, sendBulk);

    const clients = [];

    for (let i = 0; i < 40; i += 1) {
      clients.push(await connectSocks5(t, server.address().port, upstreamPort));
      clients[i].socket.resume();
    }

    await sleep(100);
    clients.forEach(client => client.socket.destroy());
    await sleep(100);

    const start = Date.now();

    await (await connectSocks5(t, server.address().port, upstreamPort)).read(1);

    assert.ok(Date.now() - start < 500, `waited ${Date.now() - start} ms`);
  });

  it('should let small messages through during bulk downloads', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const bulkPort = await startUpstream(t, sendBulk);
    const echoPort = await startUpstream(t, socket => socket.pipe(socket));

    for (let i = 0; i < 5; i += 1) {
      (await connectSocks5(t, server.address().port, bulkPort)).socket.resume();
    }

    await sleep(300);

    const client = await connectSocks5(t, server.address().port, echoPort);
    const start = Date.now();

    client.socket.write('x');
    await client.read(1);

    assert.ok(Date.now() - start < 250, `waited ${Date.now() - start} ms`);
  });
});
