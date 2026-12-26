const util = require('node:util');

// DEBUG keeps working as it did with the `debug` package: names separated by commas, with wildcards
const patterns = (process.env.DEBUG || '')
  .split(/[\s,]+/)
  .filter(Boolean)
  .map(pattern => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`));

let verbose = false;

module.exports = namespace => {
  const name = `throttle-proxy:${namespace}`;
  const enabledByEnv = patterns.some(pattern => pattern.test(name));

  return (...args) => {
    if (verbose || enabledByEnv) {
      process.stderr.write(`${name} ${util.format(...args)}\n`);
    }
  };
};

module.exports.enableAll = () => {
  verbose = true;
};
