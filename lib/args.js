const { parseArgs } = require('node:util');
const packageInfo = require('../package.json');
const DEFAULTS = require('./defaults');
const log = require('./log');

const OPTIONS = {
  port: { short: 'p', type: 'string', value: '<n>', text: 'incoming port number' },
  'incoming-speed': { short: 's', type: 'string', value: '<n>', text: 'max incoming speed (Bps)' },
  'outgoing-speed': { type: 'string', value: '<n>', text: 'max outgoing speed (Bps)' },
  delay: { short: 'd', type: 'string', value: '<n>', text: 'delay before connecting (ms)' },
  'pac-port': { type: 'string', value: '<n>', text: 'PAC-server port number, 0 turns it off' },
  host: { type: 'string', value: '<address>', text: 'address to listen on' },
  verbose: { short: 'v', type: 'boolean', text: 'cause throttle-proxy to be verbose' },
  version: { short: 'V', type: 'boolean', text: 'output the version number' },
  help: { short: 'h', type: 'boolean', text: 'output usage information' }
};

const camelCase = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());

function help() {
  const lines = Object.entries(OPTIONS).map(([name, { short, value = '', text }]) => {
    const flags = `${short ? `-${short}, ` : '    '}--${name} ${value}`;
    const fallback = DEFAULTS[camelCase(name)];

    return `    ${flags.padEnd(28)}${text}${fallback === undefined ? '' : ` (default: ${fallback})`}`;
  });

  return `
  Usage: throttle-proxy [options]

  Options:

${lines.join('\n')}
`;
}

function number(value, fallback) {
  const result = parseInt(value, 10);

  return Number.isNaN(result) ? fallback : result;
}

/**
 * Reads the command line. Prints a message and exits when there's nothing to start.
 * @param {String[]} argv
 * @return {Object}
 */
module.exports = argv => {
  let values;

  try {
    ({ values } = parseArgs({ args: argv, options: OPTIONS }));
  } catch (err) {
    process.stderr.write(`throttle-proxy: ${err.message}\nSee throttle-proxy --help\n`);
    process.exit(1);
  }

  if (values.help) {
    process.stdout.write(help());
    process.exit(0);
  }

  if (values.version) {
    process.stdout.write(`${packageInfo.version}\n`);
    process.exit(0);
  }

  if (values.verbose) {
    log.enable();
  }

  return {
    host: values.host || DEFAULTS.host,
    port: number(values.port, DEFAULTS.port),
    pacPort: number(values['pac-port'], DEFAULTS.pacPort),
    incomingSpeed: number(values['incoming-speed'], DEFAULTS.incomingSpeed),
    outgoingSpeed: number(values['outgoing-speed'], DEFAULTS.outgoingSpeed),
    delay: number(values.delay, DEFAULTS.delay)
  };
};
