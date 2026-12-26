const net = require('node:net');
const debug = require('../log')('server');
const socks = require('./socks');
const handlerFactory = require('./handler');

/**
 *
 * @param {Object} options
 * @param {Number} options.incomingSpeed in bytes per second
 * @param {Number} options.outgoingSpeed in bytes per second
 * @param {Number} options.delay in ms
 */
module.exports = options => {
  const handler = handlerFactory(options);

  return net.createServer({ allowHalfOpen: true }, client => {
    client.on('error', err => {
      debug(err.code || err.message);
    });

    const timer = setTimeout(() => {
      // a client which leaves before saying where to connect has nothing to wait for
      const leave = () => client.destroy();

      client.once('end', leave);
      socks.handshake(client, request => {
        client.removeListener('end', leave);
        handler(client)(request);
      });
    }, options.delay);

    client.once('close', () => clearTimeout(timer));
  });
};
