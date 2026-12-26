const net = require('node:net');

/**
 * Create a socket with defined connection timeout
 * @param {Object} options
 * @param {String} options.host
 * @param {Number} options.port
 * @param {Number} options.timeout
 * @return {net.Socket}
 */
module.exports = ({ host, port, timeout }) => {
  const upstream = net.connect({ host, port, allowHalfOpen: true });
  const timeoutId = setTimeout(() => {
    upstream.destroy(Object.assign(new Error('Upstream Error'), { code: 'UPSTREAM_TIMEOUT' }));
  }, timeout);
  const clear = () => clearTimeout(timeoutId);

  return upstream
    .once('connect', clear)
    .once('close', clear);
};
