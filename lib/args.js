const { parseArgs } = require('node:util');
const packageInfo = require('../package.json');
const DEFAULTS = require('./defaults');
const log = require('./log');
const { MAX_DELAY_MS } = require('./proxy/server');

const OPTIONS = {
  port: { short: 'p', type: 'string', placeholder: '<n>', description: 'port to listen on' },
  'incoming-speed': { short: 's', type: 'string', placeholder: '<n>', description: 'max incoming (download) speed, bytes/s' },
  'outgoing-speed': { type: 'string', placeholder: '<n>', description: 'max outgoing (upload) speed, bytes/s' },
  delay: { short: 'd', type: 'string', placeholder: '<n>', description: 'delay before connecting (ms)' },
  latency: { type: 'string', placeholder: '<n>', description: 'round trip time to add (ms)' },
  'pac-port': { type: 'string', placeholder: '<n>', description: 'PAC server port, 0 turns it off' },
  host: { type: 'string', placeholder: '<address>', description: 'address to listen on' },
  verbose: { short: 'v', type: 'boolean', description: 'print what the proxy does' },
  version: { short: 'V', type: 'boolean', description: 'output the version number' },
  help: { short: 'h', type: 'boolean', description: 'output usage information' }
};

const toCamelCase = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());

function formatHelp() {
  const lines = Object.entries(OPTIONS).map(([name, { short, placeholder = '', description }]) => {
    const flags = `${short ? `-${short}, ` : '    '}--${name} ${placeholder}`;
    const defaultValue = DEFAULTS[toCamelCase(name)];

    return `    ${flags.padEnd(28)}${description}${defaultValue === undefined ? '' : ` (default: ${defaultValue})`}`;
  });

  return `
  Usage: throttle-proxy [options]

  Options:

${lines.join('\n')}
`;
}

function fail(message) {
  process.stderr.write(`throttle-proxy: ${message}\nSee throttle-proxy --help\n`);
  process.exit(1);
}

function readWholeNumber(values, name, min, max = Number.MAX_SAFE_INTEGER) {
  const value = values[name];

  if (value === undefined) {
    return DEFAULTS[toCamelCase(name)];
  }

  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    fail(`--${name} expects a whole number from ${min}${max < Number.MAX_SAFE_INTEGER ? ` to ${max}` : ''}, not "${value}"`);
  }

  return Number(value);
}

/**
 * Reads the command line and turns on logging for --verbose. Prints a message and exits when there's nothing to start.
 * @param {String[]} argv
 * @return {Object}
 */
module.exports = argv => {
  let values;

  try {
    ({ values } = parseArgs({ args: argv, options: OPTIONS }));
  } catch (err) {
    fail(err.message);
  }

  if (values.help) {
    process.stdout.write(formatHelp());
    process.exit(0);
  }

  if (values.version) {
    process.stdout.write(`${packageInfo.version}\n`);
    process.exit(0);
  }

  if (values.verbose) {
    log.enableAll();
  }

  return {
    host: values.host || DEFAULTS.host,
    port: readWholeNumber(values, 'port', 0, 65535),
    pacPort: readWholeNumber(values, 'pac-port', 0, 65535),
    incomingSpeed: readWholeNumber(values, 'incoming-speed', 1),
    outgoingSpeed: readWholeNumber(values, 'outgoing-speed', 1),
    delay: readWholeNumber(values, 'delay', 0, MAX_DELAY_MS),
    latency: readWholeNumber(values, 'latency', 0, MAX_DELAY_MS)
  };
};
