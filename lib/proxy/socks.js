/**
 * The server side of the SOCKS 4, 4a and 5 handshake, without authentication
 */
const CONNECT = 1;
const MAX_HANDSHAKE_BYTES = 1024;
const ADDRESS_TYPE = { IPV4: 1, DOMAIN: 3, IPV6: 4 };
const AUTH_METHOD = { NONE: 0, NOT_ACCEPTABLE: 0xff };

const REPLY_CODES = {
  5: { success: 0, failure: 1, ENETUNREACH: 3, EHOSTUNREACH: 4, ECONNREFUSED: 5, commandNotSupported: 7, addressTypeNotSupported: 8 },
  4: { success: 0x5a, failure: 0x5b }
};

/**
 * @param {Object} request
 * @param {String} status is a name from the REPLY_CODES table or an error code
 * @return {Buffer}
 */
function buildReply(request, status) {
  const codes = REPLY_CODES[request.version];
  const code = status in codes ? codes[status] : codes.failure;

  return request.version === 5
    ? Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0])
    : Buffer.from([0, code, ...request.echo]);
}

const formatIPv6 = bytes => Array.from({ length: 8 }, (_, i) => bytes.readUInt16BE(i * 2).toString(16)).join(':');

// Each parser returns undefined while the message is incomplete

function parseSocks5Greeting(buffer) {
  if (buffer.length < 2 || buffer.length < 2 + buffer[1]) {
    return undefined;
  }

  return { length: 2 + buffer[1], noAuth: buffer.subarray(2, 2 + buffer[1]).includes(AUTH_METHOD.NONE) };
}

function parseSocks5Request(buffer) {
  if (buffer.length < 5) {
    return undefined;
  }

  const [version, command, , addressType, domainLength] = buffer;

  if (version !== 5) {
    throw new Error(`wrong SOCKS version ${version}`);
  }

  const addressLength = {
    [ADDRESS_TYPE.IPV4]: 4,
    [ADDRESS_TYPE.DOMAIN]: domainLength + 1,
    [ADDRESS_TYPE.IPV6]: 16
  }[addressType];

  if (!addressLength) {
    return { version, command, error: 'addressTypeNotSupported' };
  }

  if (buffer.length < 6 + addressLength) {
    return undefined;
  }

  const address = buffer.subarray(4, 4 + addressLength);
  const host = addressType === ADDRESS_TYPE.IPV4 ? address.join('.')
    : addressType === ADDRESS_TYPE.DOMAIN ? address.subarray(1).toString()
    : formatIPv6(address);

  return { length: 6 + addressLength, version, command, host, port: buffer.readUInt16BE(4 + addressLength) };
}

function parseSocks4Request(buffer) {
  const userIdEnd = buffer.indexOf(0, 8);

  if (buffer.length < 9 || userIdEnd < 0) {
    return undefined;
  }

  const ip = buffer.subarray(4, 8);
  let host = ip.join('.');
  let length = userIdEnd + 1;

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
 * Talks to the client until it says where to connect. Whatever it sends after that stays in the client's socket.
 * @param {net.Socket} client
 * @param {function(Object)} onRequest
 */
function handshake(client, onRequest) {
  let buffer = Buffer.alloc(0);
  let parseNext;

  function onData(data) {
    buffer = Buffer.concat([buffer, data]);

    try {
      consume();
    } catch (err) {
      client.destroy(err);
    }
  }

  function consume() {
    if (!parseNext) {
      if (buffer[0] !== 4 && buffer[0] !== 5) {
        throw new Error(`wrong SOCKS version ${buffer[0]}`);
      }

      parseNext = buffer[0] === 5 ? parseSocks5Greeting : parseSocks4Request;
    }

    const message = parseNext(buffer);

    if (!message) {
      if (buffer.length > MAX_HANDSHAKE_BYTES) {
        throw new Error('the handshake is too long');
      }

      return;
    }

    buffer = buffer.subarray(message.length || buffer.length);

    if (parseNext === parseSocks5Greeting) {
      if (!message.noAuth) {
        client.removeListener('data', onData);
        client.end(Buffer.from([5, AUTH_METHOD.NOT_ACCEPTABLE]), () => client.destroy());

        return;
      }

      client.write(Buffer.from([5, AUTH_METHOD.NONE]));
      parseNext = parseSocks5Request;

      if (buffer.length) {
        consume();
      }

      return;
    }

    client.removeListener('data', onData);
    client.pause();

    if (buffer.length) {
      client.unshift(buffer);
    }

    onRequest(message);
  }

  client.on('data', onData);
}

module.exports = {
  handshake,
  buildReply,
  CONNECT
};
