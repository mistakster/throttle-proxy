const args = require('./args');
const proxy = require('./proxy');
const proxyAutoConfig = require('./proxy-auto-config');

// a process with PID 1, as in a container, ignores these signals without handlers
['SIGINT', 'SIGTERM'].forEach(signal => {
  process.on(signal, () => process.exit(0));
});

proxy({
  port: args.port,
  incomingSpeed: args.incomingSpeed,
  outgoingSpeed: args.outgoingSpeed,
  delay: args.delay
});

if (args.pacPort) {
  proxyAutoConfig({
    port: args.port,
    pacPort: args.pacPort
  });
}
