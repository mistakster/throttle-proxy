const debug = require('./log')('server');
const createProxyServer = require('./proxy/server');
const { MAX_DELAY_MS } = createProxyServer;
const DEFAULTS = require('./defaults');

const LISTEN_RETRY_MS = 1000;

// values often come from environment variables, so numbers in strings are fine
const toNumber = value => (typeof value === 'string' && value.trim() ? Number(value) : value);

/**
 * Starts the SOCKS proxy
 * @param {Object} [userOptions]
 * @param {String} [userOptions.host] the address to listen on
 * @param {Number} [userOptions.port]
 * @param {Number} [userOptions.incomingSpeed] in bytes per second, Infinity for no limit
 * @param {Number} [userOptions.outgoingSpeed] in bytes per second, Infinity for no limit
 * @param {Number} [userOptions.delay] in ms, before a connection is handled
 * @param {Number} [userOptions.latency] round trip time to add, in ms
 * @return {net.Server}
 */
module.exports = userOptions => {
  const options = { ...DEFAULTS };

  Object.entries(userOptions || {})
    .filter(([, value]) => value !== undefined)
    .forEach(([key, value]) => {
      options[key] = value;
    });

  options.host = options.host || DEFAULTS.host;
  for (const key of ['delay', 'latency']) {
    options[key] = options[key] ? toNumber(options[key]) : 0;

    if (typeof options[key] !== 'number' || !(options[key] >= 0 && options[key] <= MAX_DELAY_MS)) {
      throw new TypeError(`${key} must be a number of ms from 0 to ${MAX_DELAY_MS}`);
    }
  }

  for (const key of ['incomingSpeed', 'outgoingSpeed']) {
    options[key] = toNumber(options[key]);

    if (typeof options[key] !== 'number' || !(options[key] > 0)) {
      throw new TypeError(`${key} must be a positive number of bytes per second`);
    }
  }

  debug(options);

  const proxy = createProxyServer(options);
  let retryTimer;
  const originalClose = proxy.close;

  proxy.close = callback => {
    clearTimeout(retryTimer);

    return originalClose.call(proxy, callback);
  };

  return proxy
    .on('error', err => {
      debug('error', err.code);

      // a failure to listen mustn't go unnoticed just because of this listener
      if (err.code !== 'EADDRINUSE' && !proxy.listening && proxy.listenerCount('error') === 1) {
        throw err;
      }

      // a busy port may become free; other errors won't go away by themselves
      if (err.code === 'EADDRINUSE' && !proxy.listening) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          debug('the port is busy, trying again');
          proxy.listen(options.port, options.host);
        }, LISTEN_RETRY_MS);
      }
    })
    .on('connection', () => {
      debug('connection');
    })
    .on('listening', () => {
      debug('ready');
    })
    .listen(options.port, options.host);
};
