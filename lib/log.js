const util = require('node:util');

// DEBUG=throttle-proxy:* keeps working as it did with the `debug` package
let enabled = /throttle-proxy/.test(process.env.DEBUG || '');

module.exports = namespace => (...args) => {
  if (enabled) {
    process.stderr.write(`throttle-proxy:${namespace} ${util.format(...args)}\n`);
  }
};

module.exports.enable = () => {
  enabled = true;
};
