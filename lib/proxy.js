const debug = require('./log')('server');
const createProxyServer = require('./proxy/server');
const DEFAULTS = require('./defaults');

const isSpeed = value => value > 0;

// values often come from environment variables, so numbers in strings are fine
const toNumber = value => (typeof value === 'string' && value.trim() ? Number(value) : value);

/**
 *
 * @param {Object} [userOptions]
 * @param {String} [userOptions.host] the address to listen on
 * @param {Number} [userOptions.port]
 * @param {Number} [userOptions.incomingSpeed] in bytes per second, Infinity for no limit
 * @param {Number} [userOptions.outgoingSpeed] in bytes per second, Infinity for no limit
 * @param {Number} [userOptions.delay] in ms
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
  options.delay = Number(options.delay) || 0;

  for (const key of ['incomingSpeed', 'outgoingSpeed']) {
    options[key] = toNumber(options[key]);

    if (typeof options[key] !== 'number' || !isSpeed(options[key])) {
      throw new TypeError(`${key} must be a positive number of bytes per second`);
    }
  }

  debug(options);

  const proxy = createProxyServer(options);
  let restart;
  const close = proxy.close;

  proxy.close = callback => {
    clearTimeout(restart);

    return close.call(proxy, callback);
  };

  return proxy
    .on('error', err => {
      debug('error', err.code);

      // a busy port may become free; other errors won't go away by themselves
      if (err.code === 'EADDRINUSE' && !proxy.listening) {
        clearTimeout(restart);
        restart = setTimeout(() => {
          debug('restarting...');
          proxy.listen(options.port, options.host);
        }, 1000);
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
