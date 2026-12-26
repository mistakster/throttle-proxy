const net = require('node:net');
const path = require('node:path');

const packageRoot = path.join(__dirname, '..');
const createProxy = require(packageRoot);

const listen = (server, host = '127.0.0.1') => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, host, () => resolve(server.address().port));
});

const once = (emitter, event) => new Promise(resolve => emitter.once(event, resolve));

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function startProxy(t, options) {
  const server = createProxy({ port: 0, incomingSpeed: 1e8, outgoingSpeed: 1e8, ...options });
  const sockets = new Set();

  server.on('connection', socket => sockets.add(socket));
  t.after(() => {
    sockets.forEach(socket => socket.destroy());
    server.close();
  });
  await once(server, 'listening');

  return server;
}

/**
 * The server which clients reach through the proxy
 * @return {Promise<Number>} its port
 */
async function startUpstream(t, onConnection, host) {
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
async function openClient(t, proxyPort) {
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

const readText = async client => (await client.readAll()).toString();

const sendHello = socket => socket.end('hello');

const portBytes = port => [port >> 8, port & 255];

// the address type byte followed by the address, as in a SOCKS5 request
const socksAddress = {
  ipv4: host => [1, ...host.split('.').map(Number)],
  domain: host => [3, host.length, ...Buffer.from(host)],
  ipv6Loopback: () => [4, ...Array(15).fill(0), 1]
};

async function connectSocks5(t, proxyPort, upstreamPort, target = socksAddress.ipv4('127.0.0.1')) {
  const client = await openClient(t, proxyPort);

  client.send([5, 1, 0]);
  await client.read(2);
  client.send([5, 1, 0, ...target, ...portBytes(upstreamPort)]);
  client.reply = [...await client.read(10)];

  return client;
}

module.exports = {
  packageRoot, createProxy, listen, once, sleep, startProxy, startUpstream,
  openClient, connectSocks5, readText, sendHello, socksAddress, portBytes
};
