const debug = require('debug');
const program = require('commander');
const packageInfo = require('../package.json');
const DEFAULTS = require('./defaults');

function parser(str, defaultValue) {
  const value = parseInt(str, 10);

  return isNaN(value) ? defaultValue : value;
}

program
  .option(
    '-p, --port <n>',
    'incoming port number',
    parser,
    DEFAULTS.port
  )
  .option(
    '-s, --incoming-speed <n>',
    'max incoming speed (Bps)',
    parser,
    DEFAULTS.incomingSpeed
  )
  .option(
    '    --outgoing-speed <n>',
    'max outgoing speed (Bps)',
    parser,
    DEFAULTS.outgoingSpeed
  )
  .option(
    '-d, --delay <n>',
    'delay response by time (ms)',
    parser,
    DEFAULTS.delay
  )
  .option(
    '    --pac-port <n>',
    'PAC-server port number',
    parser,
    DEFAULTS.pacPort
  )
  .option(
    '-v, --verbose',
    'cause throttle-proxy to be verbose'
  )
  .version(packageInfo.version)
  .parse(process.argv);

if (program.verbose) {
  debug.enable('throttle-proxy:*');
}

module.exports = program;
