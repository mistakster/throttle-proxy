const assert = require('node:assert/strict');
const net = require('node:net');
const { describe, it } = require('node:test');
const { listen, once, startProxy, startOrigin, client, connect5, address, port16 } = require('./helpers');

const hello = socket => socket.end('hello');
const text = async c => (await c.readAll()).toString();

describe('SOCKS5', () => {
  for (const [name, target] of [['IPv4', address.ipv4('127.0.0.1')], ['a domain name', address.domain('localhost')]]) {
    it(`should connect by ${name}`, async t => {
      const server = await startProxy(t);
      const c = await connect5(t, server.address().port, await startOrigin(t, hello), target);

      assert.deepEqual(c.reply, [5, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
      assert.equal(await text(c), 'hello');
    });
  }

  it('should connect by IPv6', async t => {
    const server = await startProxy(t);
    const c = await connect5(t, server.address().port, await startOrigin(t, hello, '::1'), address.ipv6Loopback());

    assert.equal(c.reply[1], 0);
    assert.equal(await text(c), 'hello');
  });

  it('should refuse clients which only offer a password', async t => {
    const server = await startProxy(t);
    const c = await client(t, server.address().port);

    c.send([5, 1, 2]);

    assert.deepEqual([...await c.readAll()], [5, 255]);
  });

  it('should refuse commands other than CONNECT', async t => {
    const server = await startProxy(t);
    const c = await client(t, server.address().port);

    c.send([5, 1, 0]);
    await c.read(2);
    c.send([5, 2, 0, ...address.ipv4('127.0.0.1'), 0, 80]);

    assert.equal((await c.readAll())[1], 7);
  });

  it('should report a refused connection', async t => {
    const server = await startProxy(t);
    const closed = net.createServer();
    const port = await listen(closed);

    closed.close();

    const c = await connect5(t, server.address().port, port);

    assert.equal(c.reply[1], 5);
    assert.equal((await c.readAll()).length, 0);
  });

  it('should accept a request which arrives byte by byte', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, hello);
    const c = await client(t, server.address().port);

    for (const byte of [5, 1, 0, 5, 1, 0, ...address.ipv4('127.0.0.1'), ...port16(port)]) {
      c.send([byte]);
      await new Promise(resolve => setTimeout(resolve, 5));
    }

    assert.equal((await c.read(12))[3], 0);
    assert.equal(await text(c), 'hello');
  });

  it('should forward data sent together with the request', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, socket => socket.once('data', data => socket.end(`got ${data}`)));
    const c = await client(t, server.address().port);

    c.send([5, 1, 0]);
    await c.read(2);
    c.send([5, 1, 0, ...address.ipv4('127.0.0.1'), ...port16(port), ...Buffer.from('ping')]);
    await c.read(10);

    assert.equal(await text(c), 'got ping');
  });
});

describe('SOCKS4', () => {
  it('should connect by IPv4', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, hello);
    const c = await client(t, server.address().port);

    c.send([4, 1, ...port16(port), 127, 0, 0, 1, ...Buffer.from('user'), 0]);

    assert.equal((await c.read(8))[1], 0x5a);
    assert.equal(await text(c), 'hello');
  });

  it('should connect by a domain name (SOCKS4a)', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, hello);
    const c = await client(t, server.address().port);

    c.send([4, 1, ...port16(port), 0, 0, 0, 1, 0, ...Buffer.from('localhost'), 0]);

    assert.equal((await c.read(8))[1], 0x5a);
    assert.equal(await text(c), 'hello');
  });
});

describe('Closing', () => {
  it('should deliver a whole upload when the client closes right after it', async t => {
    const server = await startProxy(t, { outgoingSpeed: 200000 });
    let received = 0;
    let finished;
    const done = new Promise(resolve => { finished = resolve; });
    const port = await startOrigin(t, socket => {
      socket.on('data', data => { received += data.length; });
      socket.on('end', () => {
        socket.end();
        finished();
      });
    });
    const c = await connect5(t, server.address().port, port);

    c.socket.end(Buffer.alloc(100000));
    await done;

    assert.equal(received, 100000);
  });

  it('should close the upstream when the client is reset', async t => {
    const server = await startProxy(t);
    let closed;
    const done = new Promise(resolve => { closed = resolve; });
    const port = await startOrigin(t, socket => socket.on('end', closed).on('error', closed).resume());
    const c = await connect5(t, server.address().port, port);

    c.socket.resetAndDestroy();
    await done;
  });

  it('should close the client when the upstream is reset', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, socket => setTimeout(() => socket.resetAndDestroy(), 50));
    const c = await connect5(t, server.address().port, port);

    assert.equal((await c.readAll()).length, 0);
  });
});

describe('Half-closed connection', () => {
  it('should still receive the answer after the client stops sending', async t => {
    const server = await startProxy(t);
    const port = await startOrigin(t, socket => socket.resume().on('end', () => setTimeout(() => socket.end('done'), 50)));
    const c = await connect5(t, server.address().port, port);

    c.socket.end('request');

    assert.equal(await text(c), 'done');
  });
});

describe('Speed', () => {
  const size = 150000;
  const data = socket => socket.end(Buffer.alloc(size));

  async function seconds(t, clients, options) {
    const server = await startProxy(t, options);
    const port = await startOrigin(t, data);
    const start = Date.now();
    const received = await Promise.all(Array.from({ length: clients }, async () => (
      (await (await connect5(t, server.address().port, port)).readAll()).length
    )));

    assert.deepEqual(received, Array(clients).fill(size));

    return (Date.now() - start) / 1000;
  }

  it('should limit the download speed', async t => {
    const time = await seconds(t, 1, { incomingSpeed: 100000 });

    assert.ok(time > 1.2 && time < 3, `took ${time}s`);
  });

  it('should share the limit between clients', async t => {
    const time = await seconds(t, 3, { incomingSpeed: 300000 });

    assert.ok(time > 1.2 && time < 3, `took ${time}s`);
  });

  it('should limit the upload speed', async t => {
    const server = await startProxy(t, { outgoingSpeed: 100000 });
    let finished;
    const done = new Promise(resolve => { finished = resolve; });
    let received = 0;
    const port = await startOrigin(t, socket => socket.on('data', chunk => {
      received += chunk.length;
      if (received === size) finished();
    }));
    const c = await connect5(t, server.address().port, port);
    const start = Date.now();

    c.socket.write(Buffer.alloc(size));
    await done;

    const time = (Date.now() - start) / 1000;

    assert.ok(time > 1.2 && time < 3, `took ${time}s`);
  });

  it('should delay the connection', async t => {
    const server = await startProxy(t, { delay: 400 });
    const port = await startOrigin(t, hello);
    const start = Date.now();

    await connect5(t, server.address().port, port);

    assert.ok(Date.now() - start >= 390);
  });
});

describe('Listening address', () => {
  it('should be the local machine by default', async t => {
    const server = await startProxy(t);

    assert.equal(server.address().address, '127.0.0.1');
  });

  it('should be configurable', async t => {
    const server = await startProxy(t, { host: '0.0.0.0' });

    assert.equal(server.address().address, '0.0.0.0');
  });
});
