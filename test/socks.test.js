const assert = require('node:assert/strict');
const net = require('node:net');
const { describe, it } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const {
  listen, startProxy, startUpstream, openClient, connectSocks5, readText, sendHello, socksAddress, portBytes
} = require('./helpers');

describe('SOCKS5', () => {
  for (const [name, target] of [['IPv4', socksAddress.ipv4('127.0.0.1')], ['a domain name', socksAddress.domain('localhost')]]) {
    it(`should connect by ${name}`, async t => {
      const server = await startProxy(t);
      const client = await connectSocks5(t, server.address().port, await startUpstream(t, sendHello), target);

      assert.deepEqual(client.reply, [5, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
      assert.equal(await readText(client), 'hello');
    });
  }

  it('should connect by IPv6', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, sendHello, '::1');
    const client = await connectSocks5(t, server.address().port, upstreamPort, socksAddress.ipv6Loopback());

    assert.equal(client.reply[1], 0);
    assert.equal(await readText(client), 'hello');
  });

  it('should refuse clients which only offer a password', async t => {
    const server = await startProxy(t);
    const client = await openClient(t, server.address().port);

    client.send([5, 1, 2]);

    assert.deepEqual([...await client.readAll()], [5, 255]);
  });

  it('should refuse commands other than CONNECT', async t => {
    const server = await startProxy(t);
    const client = await openClient(t, server.address().port);

    client.send([5, 1, 0]);
    await client.read(2);
    client.send([5, 2, 0, ...socksAddress.ipv4('127.0.0.1'), 0, 80]);

    assert.equal((await client.readAll())[1], 7);
  });

  it('should reply "connection refused" when the upstream refuses', async t => {
    const server = await startProxy(t);
    const unusedServer = net.createServer();
    const unusedPort = await listen(unusedServer);

    unusedServer.close();

    const client = await connectSocks5(t, server.address().port, unusedPort);

    assert.equal(client.reply[1], 5);
    assert.equal((await client.readAll()).length, 0);
  });

  it('should accept a request which arrives byte by byte', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, sendHello);
    const client = await openClient(t, server.address().port);

    for (const byte of [5, 1, 0, 5, 1, 0, ...socksAddress.ipv4('127.0.0.1'), ...portBytes(upstreamPort)]) {
      client.send([byte]);
      await sleep(5);
    }

    assert.equal((await client.read(12))[3], 0);
    assert.equal(await readText(client), 'hello');
  });

  it('should forward data sent together with the request', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, socket => socket.once('data', data => socket.end(`got ${data}`)));
    const client = await openClient(t, server.address().port);

    client.send([5, 1, 0]);
    await client.read(2);
    client.send([5, 1, 0, ...socksAddress.ipv4('127.0.0.1'), ...portBytes(upstreamPort), ...Buffer.from('ping')]);
    await client.read(10);

    assert.equal(await readText(client), 'got ping');
  });
});

describe('SOCKS4', () => {
  it('should connect by IPv4', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, sendHello);
    const client = await openClient(t, server.address().port);

    client.send([4, 1, ...portBytes(upstreamPort), 127, 0, 0, 1, ...Buffer.from('user'), 0]);

    assert.equal((await client.read(8))[1], 0x5a);
    assert.equal(await readText(client), 'hello');
  });

  it('should connect by a domain name (SOCKS4a)', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, sendHello);
    const client = await openClient(t, server.address().port);

    client.send([4, 1, ...portBytes(upstreamPort), 0, 0, 0, 1, 0, ...Buffer.from('localhost'), 0]);

    assert.equal((await client.read(8))[1], 0x5a);
    assert.equal(await readText(client), 'hello');
  });
});
