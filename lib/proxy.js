const debug = require('./log')('server');
const createProxyServer = require('./proxy/server');
const DEFAULTS = require('./defaults');

const isPositive = value => Number.isFinite(value) && value > 0;

/**
 *
 * @param {Object} [userOptions]
 * @param {String} [userOptions.host] the address to listen on
 * @param {Number} [userOptions.port]
 * @param {Number} [userOptions.incomingSpeed] in bytes per second
 * @param {Number} [userOptions.outgoingSpeed] in bytes per second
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

  for (const key of ['incomingSpeed', 'outgoingSpeed']) {
    if (!isPositive(options[key])) {
      options[key] = DEFAULTS[key];
    }
  }

  debug(options);

  const proxy = createProxyServer(options);
  let restart;

  return proxy
    .on('error', err => {
      debug('error', err.code);

      clearTimeout(restart);
      restart = setTimeout(() => {
        debug('restarting...');
        proxy.close();
        proxy.listen(options.port, options.host);
      }, 1000);
    })
    .on('connection', () => {
      debug('connection');
    })
    .on('listening', () => {
      debug('ready');
    })
    .listen(options.port, options.host);
};
