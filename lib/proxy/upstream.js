const net = require('node:net');

/**
 * Create a socket which gives up if it cannot connect in time
 * @param {Object} options
 * @param {String} options.host
 * @param {Number} options.port
 * @param {Number} options.connectTimeoutMs
 * @return {net.Socket}
 */
module.exports = ({ host, port, connectTimeoutMs }) => {
  const upstream = net.connect({ host, port, allowHalfOpen: true });

  upstream.setNoDelay();
  const connectTimer = setTimeout(() => {
    upstream.destroy(Object.assign(new Error('connecting to the upstream timed out'), { code: 'UPSTREAM_TIMEOUT' }));
  }, connectTimeoutMs);
  const clearConnectTimer = () => clearTimeout(connectTimer);

  return upstream
    .once('connect', clearConnectTimer)
    .once('close', clearConnectTimer);
};
