const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { describe, it } = require('node:test');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const {
  packageRoot, createProxy, listen, startProxy, startUpstream, connectSocks5
} = require('./helpers');

const latency = 400;
const timed = async action => {
  const start = Date.now();
  const result = await action();

  return [Date.now() - start, result];
};

async function connectThroughLatency(t, onConnection, options) {
  const server = await startProxy(t, { latency, ...options });
  const upstreamPort = await startUpstream(t, onConnection);

  return connectSocks5(t, server.address().port, upstreamPort);
}

describe('Latency', () => {
  it('should answer a connection request after a round trip', async t => {
    const [ms, client] = await timed(() => connectThroughLatency(t, () => {}));

    assert.equal(client.reply[1], 0);
    assert.ok(ms >= 390 && ms < 600, `${ms} ms`);
  });

  it('should add a round trip to every exchange', async t => {
    const client = await connectThroughLatency(t, socket => socket.pipe(socket));

    for (let i = 0; i < 3; i += 1) {
      const [ms] = await timed(() => {
        client.socket.write('ping');

        return client.read(4);
      });

      assert.ok(ms >= 390 && ms < 600, `${ms} ms`);
    }
  });

  it('should not reduce the throughput', async t => {
    const client = await connectThroughLatency(t, socket => socket.end(Buffer.alloc(20e6)));
    const [ms, data] = await timed(() => client.readAll());

    assert.equal(data.length, 20e6);
    assert.ok(ms >= 190 && ms < 1500, `${ms} ms`);
  });

  it('should not lower a high speed limit', async t => {
    const size = 200e6;
    const client = await connectThroughLatency(t, socket => socket.end(Buffer.alloc(size)), { incomingSpeed: size });
    let received = 0;
    const [ms] = await timed(() => {
      // readAll() would be too slow for this much data
      client.socket.removeAllListeners('data');
      client.socket.on('data', data => { received += data.length; });

      return once(client.socket, 'end');
    });

    assert.equal(received, size);
    assert.ok(ms < 2200, `${ms} ms`);
  });

  it('should delay the end of an upload together with its data', async t => {
    let received = 0;
    let resolveEnded;
    const ended = new Promise(resolve => { resolveEnded = resolve; });
    const client = await connectThroughLatency(t, socket => {
      socket.on('data', data => { received += data.length; });
      socket.on('end', resolveEnded);
    });
    const [ms] = await timed(() => {
      client.socket.end(Buffer.alloc(100000));

      return ended;
    });

    assert.equal(received, 100000);
    assert.ok(ms >= 190, `${ms} ms`);
  });

  it('should report a refused connection after a round trip', async t => {
    const server = await startProxy(t, { latency });
    const unusedServer = net.createServer();
    const unusedPort = await listen(unusedServer);

    unusedServer.close();

    const [ms, client] = await timed(() => connectSocks5(t, server.address().port, unusedPort));

    assert.equal(client.reply[1], 5);
    assert.ok(ms >= 390, `${ms} ms`);
  });

  it('should survive an upstream which resets before the reply is sent', async t => {
    const server = await startProxy(t, { latency });
    const upstreamPort = await startUpstream(t, socket => setTimeout(() => socket.resetAndDestroy(), 100));
    const client = await connectSocks5(t, server.address().port, upstreamPort);

    await client.readAll();

    assert.equal(server.listening, true);
  });

  it('should not end normally when the upstream resets mid-response', async t => {
    const client = await connectThroughLatency(t, socket => {
      socket.write(Buffer.alloc(100000));
      setTimeout(() => socket.resetAndDestroy(), 700);
    }, { incomingSpeed: 100000 });
    let wasReset = false;

    client.socket.on('error', () => { wasReset = true; });

    const { length } = await client.readAll();

    await sleep(100);
    assert.ok(length === 100000 || wasReset, `a regular end after ${length} bytes`);
  });

  it('should hold back the sender when too much data is waiting', async t => {
    const createDelayLine = require(path.join(packageRoot, 'lib/proxy/delay-line'));
    const line = createDelayLine(200);
    let accepted = false;

    t.after(() => line.destroy());
    line.resume();
    line.write(Buffer.alloc(17 * 1024 * 1024), () => { accepted = true; });
    await sleep(50);
    assert.equal(accepted, false);
    line.end();
    await once(line, 'end');
    assert.equal(accepted, true);
  });

  it('should reject a latency which a timer cannot keep', () => {
    for (const value of ['slow', -1, Infinity, 2 ** 31]) {
      assert.throws(() => createProxy({ port: 0, latency: value }).close(), /latency/, String(value));
    }
  });
});
