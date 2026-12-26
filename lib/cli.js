const readArgs = require('./args');
const proxy = require('./proxy');
const proxyAutoConfig = require('./proxy-auto-config');

const options = readArgs(process.argv.slice(2));

// a process with PID 1, as in a container, ignores these signals without handlers
['SIGINT', 'SIGTERM'].forEach(signal => {
  process.on(signal, () => process.exit(0));
});

proxy(options).on('error', err => {
  const busy = err.code === 'EADDRINUSE';

  process.stderr.write(`throttle-proxy: ${err.message}${busy ? ', trying again' : ''}\n`);

  if (!busy) {
    process.exit(1);
  }
});

if (options.pacPort) {
  proxyAutoConfig(options);
}
