const net = require('node:net');
const path = require('node:path');

// TP_ROOT points the tests at another version of the package, to compare behavior
const root = process.env.TP_ROOT || path.join(__dirname, '..');
const proxy = require(path.join(root, 'lib/proxy'));

const listen = (server, host = '127.0.0.1') => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, host, () => resolve(server.address().port));
});

const once = (emitter, event) => new Promise(resolve => emitter.once(event, resolve));

async function startProxy(t, options) {
  const server = proxy({ port: 0, incomingSpeed: 1e8, outgoingSpeed: 1e8, ...options });
  const sockets = new Set();

  server.on('connection', socket => sockets.add(socket));
  t.after(() => {
    sockets.forEach(socket => socket.destroy());
    server.close();
  });
  await once(server, 'listening');

  return server;
}

async function startOrigin(t, onConnection, host) {
  const sockets = new Set();
  const server = net.createServer({ allowHalfOpen: true }, socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    onConnection(socket);
  });

  t.after(() => {
    sockets.forEach(socket => socket.destroy());
    server.close();
  });

  return listen(server, host);
}

/**
 * A minimal SOCKS client
 */
async function client(t, proxyPort) {
  const socket = net.connect(proxyPort, '127.0.0.1');
  let buffer = Buffer.alloc(0);
  let ended = false;
  let wake = () => {};

  socket.on('data', data => {
    buffer = Buffer.concat([buffer, data]);
    wake();
  });
  socket.on('end', () => {
    ended = true;
    wake();
  });
  socket.on('error', () => {
    ended = true;
    wake();
  });
  t.after(() => socket.destroy());
  await once(socket, 'connect');

  async function read(length) {
    while (buffer.length < length && !ended) {
      await new Promise(resolve => { wake = resolve; });
    }

    const result = buffer.subarray(0, length);
    buffer = buffer.subarray(result.length);

    return result;
  }

  return {
    socket,
    read,
    readAll: () => read(Infinity),
    send: bytes => socket.write(Buffer.from(bytes))
  };
}

const port16 = port => [port >> 8, port & 255];

const address = {
  ipv4: host => [1, ...host.split('.').map(Number)],
  domain: host => [3, host.length, ...Buffer.from(host)],
  ipv6Loopback: () => [4, ...Array(15).fill(0), 1]
};

async function connect5(t, proxyPort, port, target = address.ipv4('127.0.0.1')) {
  const c = await client(t, proxyPort);

  c.send([5, 1, 0]);
  await c.read(2);
  c.send([5, 1, 0, ...target, ...port16(port)]);
  c.reply = [...await c.read(10)];

  return c;
}

module.exports = { root, proxy, listen, once, startProxy, startOrigin, client, connect5, address, port16 };
