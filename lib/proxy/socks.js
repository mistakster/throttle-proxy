/**
 * The server side of the SOCKS 4, 4a and 5 handshake, without authentication
 */
const CONNECT = 1;
const MAX_HANDSHAKE = 1024;

const STATUS = {
  5: { success: 0, failure: 1, ENETUNREACH: 3, EHOSTUNREACH: 4, ECONNREFUSED: 5, command: 7, address: 8 },
  4: { success: 0x5a, failure: 0x5b }
};

/**
 * @param {Object} request
 * @param {String} status is a name from the STATUS table or an error code
 * @return {Buffer}
 */
function reply(request, status) {
  const statuses = STATUS[request.version];
  const code = status in statuses ? statuses[status] : statuses.failure;

  return request.version === 5
    ? Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0])
    : Buffer.from([0, code, ...request.echo]);
}

const formatIPv6 = bytes => Array.from({ length: 8 }, (_, i) => bytes.readUInt16BE(i * 2).toString(16)).join(':');

// Each parser returns undefined while the message is incomplete

function parseGreeting5(buffer) {
  if (buffer.length < 2 || buffer.length < 2 + buffer[1]) {
    return undefined;
  }

  return { length: 2 + buffer[1], noAuth: buffer.subarray(2, 2 + buffer[1]).includes(0) };
}

function parseRequest5(buffer) {
  if (buffer.length < 5) {
    return undefined;
  }

  const [version, command, , type, first] = buffer;

  if (version !== 5) {
    throw new Error(`wrong SOCKS version ${version}`);
  }

  const size = { 1: 4, 3: first + 1, 4: 16 }[type];

  if (!size) {
    return { version, command, error: 'address' };
  }

  if (buffer.length < 6 + size) {
    return undefined;
  }

  const address = buffer.subarray(4, 4 + size);
  const host = type === 1 ? address.join('.')
    : type === 3 ? address.subarray(1).toString()
    : formatIPv6(address);

  return { length: 6 + size, version, command, host, port: buffer.readUInt16BE(4 + size) };
}

function parseRequest4(buffer) {
  const userEnd = buffer.indexOf(0, 8);

  if (buffer.length < 9 || userEnd < 0) {
    return undefined;
  }

  const ip = buffer.subarray(4, 8);
  let host = ip.join('.');
  let length = userEnd + 1;

  // SOCKS4a: the address 0.0.0.x means that a domain name follows
  if (ip[0] === 0 && ip[1] === 0 && ip[2] === 0 && ip[3] !== 0) {
    const hostEnd = buffer.indexOf(0, length);

    if (hostEnd < 0) {
      return undefined;
    }

    host = buffer.subarray(length, hostEnd).toString();
    length = hostEnd + 1;
  }

  return {
    length,
    version: 4,
    command: buffer[1],
    host,
    port: buffer.readUInt16BE(2),
    echo: Buffer.from(buffer.subarray(2, 8))
  };
}

/**
 * Talks to the client until it says where to connect. Whatever it sends after that stays in the socket.
 * @param {net.Socket} socket
 * @param {function(Object)} onRequest
 */
function handshake(socket, onRequest) {
  let buffer = Buffer.alloc(0);
  let parse;

  function onData(data) {
    buffer = Buffer.concat([buffer, data]);

    try {
      consume();
    } catch (err) {
      socket.destroy(err);
    }
  }

  function consume() {
    if (!parse) {
      if (buffer[0] !== 4 && buffer[0] !== 5) {
        throw new Error(`wrong SOCKS version ${buffer[0]}`);
      }

      parse = buffer[0] === 5 ? parseGreeting5 : parseRequest4;
    }

    const message = parse(buffer);

    if (!message) {
      if (buffer.length > MAX_HANDSHAKE) {
        throw new Error('the handshake is too long');
      }

      return;
    }

    buffer = buffer.subarray(message.length || buffer.length);

    if (parse === parseGreeting5) {
      if (!message.noAuth) {
        socket.removeListener('data', onData);
        socket.end(Buffer.from([5, 0xff]), () => socket.destroy());

        return;
      }

      socket.write(Buffer.from([5, 0]));
      parse = parseRequest5;

      if (buffer.length) {
        consume();
      }

      return;
    }

    socket.removeListener('data', onData);
    socket.pause();

    if (buffer.length) {
      socket.unshift(buffer);
    }

    onRequest(message);
  }

  socket.on('data', onData);
}

module.exports = {
  handshake,
  reply,
  CONNECT
};
