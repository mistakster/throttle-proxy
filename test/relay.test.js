const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { startProxy, startUpstream, connectSocks5, readText } = require('./helpers');

describe('Closing', () => {
  it('should deliver a whole upload when the client closes right after it', async t => {
    const server = await startProxy(t, { outgoingSpeed: 200000 });
    let received = 0;
    let resolveUploaded;
    const uploaded = new Promise(resolve => { resolveUploaded = resolve; });
    const upstreamPort = await startUpstream(t, socket => {
      socket.on('data', data => { received += data.length; });
      socket.on('end', () => {
        socket.end();
        resolveUploaded();
      });
    });
    const client = await connectSocks5(t, server.address().port, upstreamPort);

    client.socket.end(Buffer.alloc(100000));
    await uploaded;

    assert.equal(received, 100000);
  });

  it('should close the upstream when the client is reset', async t => {
    const server = await startProxy(t);
    let resolveClosed;
    const closed = new Promise(resolve => { resolveClosed = resolve; });
    const upstreamPort = await startUpstream(t, socket => {
      socket.on('end', resolveClosed).on('error', resolveClosed).resume();
    });
    const client = await connectSocks5(t, server.address().port, upstreamPort);

    client.socket.resetAndDestroy();
    await closed;
  });

  it('should close the client when the upstream is reset', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, socket => setTimeout(() => socket.resetAndDestroy(), 50));
    const client = await connectSocks5(t, server.address().port, upstreamPort);

    assert.equal((await client.readAll()).length, 0);
  });

  it('should not end normally when the upstream resets mid-response', async t => {
    const server = await startProxy(t, { incomingSpeed: 100000 });
    const upstreamPort = await startUpstream(t, socket => {
      socket.write(Buffer.alloc(100000));
      setTimeout(() => socket.resetAndDestroy(), 200);
    });
    const client = await connectSocks5(t, server.address().port, upstreamPort);
    let wasReset = false;

    client.socket.on('error', () => { wasReset = true; });

    const { length } = await client.readAll();

    await sleep(100);
    assert.ok(length === 100000 || wasReset, `a regular end after ${length} bytes`);
  });
});

describe('Half-closed connection', () => {
  it('should still receive the answer after the client stops sending', async t => {
    const server = await startProxy(t);
    const upstreamPort = await startUpstream(t, socket => {
      socket.resume().on('end', () => setTimeout(() => socket.end('done'), 50));
    });
    const client = await connectSocks5(t, server.address().port, upstreamPort);

    client.socket.end('request');

    assert.equal(await readText(client), 'done');
  });
});
