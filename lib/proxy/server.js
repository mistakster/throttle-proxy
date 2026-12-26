const net = require('node:net');
const debug = require('../log')('server');
const socks = require('./socks');
const createRequestHandler = require('./request-handler');

const HANDSHAKE_TIMEOUT_MS = 30000;
// a longer timer fires at once, and the handshake timer lasts for the delay too
const MAX_DELAY_MS = 2 ** 31 - 1 - HANDSHAKE_TIMEOUT_MS;

/**
 * Creates the SOCKS server, not yet listening
 * @param {Object} options
 * @param {Number} options.incomingSpeed in bytes per second
 * @param {Number} options.outgoingSpeed in bytes per second
 * @param {Number} options.delay in ms
 * @param {Number} options.latency in ms
 */
module.exports = options => {
  const handleRequest = createRequestHandler(options);

  return net.createServer({ allowHalfOpen: true }, client => {
    // pieces are paced here already, and Nagle's algorithm would bunch them up again
    client.setNoDelay();

    client.on('error', err => {
      debug(err.code || err.message);
    });

    // a client which leaves before saying where to connect has nothing to wait for
    const dropClient = () => client.destroy();
    const handshakeTimer = setTimeout(dropClient, HANDSHAKE_TIMEOUT_MS + options.delay);
    const delayTimer = setTimeout(() => {
      socks.handshake(client, request => {
        clearTimeout(handshakeTimer);
        client.removeListener('end', dropClient);
        handleRequest(client, request);
      });
    }, options.delay);

    client.once('end', dropClient);
    client.once('close', () => {
      clearTimeout(delayTimer);
      clearTimeout(handshakeTimer);
    });
  });
};

module.exports.MAX_DELAY_MS = MAX_DELAY_MS;
