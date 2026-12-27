const assert = require('node:assert/strict');
const net = require('node:net');
const { describe, it } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { startProxy, startUpstream, connectSocks5, sendHello, socksAddress, portBytes } = require('./helpers');

const countConnections = server => new Promise(resolve => server.getConnections((_, count) => resolve(count)));

describe('Clients which give up', () => {
  it('should survive clients which reset while it connects upstream', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, socket => socket.end());
    const request = Buffer.from([5, 1, 0, 5, 1, 0, ...socksAddress.ipv4('127.0.0.1'), ...portBytes(upstreamPort)]);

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
    it(`should release connections ended before a request (delay ${delay})`, async t => {
      const server = await startProxy(t, { delay });
      const clients = Array.from({ length: 50 }, () => {
        const socket = net.connect(server.address().port, '127.0.0.1', () => socket.end());

        socket.on('error', () => {});
        socket.resume();

        return socket;
      });

      t.after(() => clients.forEach(socket => socket.destroy()));
      await sleep(500);

      assert.equal(await countConnections(server), 0);
    });
  }
});

// with Nagle's algorithm, pieces wait for an acknowledgement and then arrive in bunches
describe('Pacing', () => {
  it('should send at once to the client and to the upstream', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, sendHello);
    const sockets = new Set();
    const setNoDelay = net.Socket.prototype.setNoDelay;

    t.mock.method(net.Socket.prototype, 'setNoDelay', function record(...args) {
      sockets.add(this);

      return setNoDelay.apply(this, args);
    });
    await connectSocks5(t, server.address().port, upstreamPort);

    assert.equal(sockets.size, 2);
  });
});

describe('Delay', () => {
  it('should wait for the configured delay before connecting', async t => {
    const server = await startProxy(t, { delay: 400 });
    const upstreamPort = await startUpstream(t, sendHello);
    const start = Date.now();

    await connectSocks5(t, server.address().port, upstreamPort);

    assert.ok(Date.now() - start >= 390);
  });
});
