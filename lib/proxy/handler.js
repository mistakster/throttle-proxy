const relay = require('./relay');
const debug = require('../log')('handler');
const socks = require('./socks');
const Channel = require('./throttle');
const createUpstream = require('./upstream');

module.exports = options => {
  const inputChannel = new Channel(options.incomingSpeed);
  const outputChannel = new Channel(options.outgoingSpeed);

  return client => request => {
    const { version, command, host, port, error } = request;
    const refuse = status => {
      debug(`refusing: ${status}`);
      client.resume();
      client.end(socks.reply(request, status), () => client.destroy());
    };

    if (error) {
      return refuse(error);
    }

    // only "CONNECT" command is supported
    if (command !== socks.CONNECT) {
      return refuse('command');
    }

    if (!port || !host) {
      return refuse('failure');
    }

    debug(`SOCKS${version}, connect to ${host}:${port}`);

    let upstream;

    try {
      upstream = createUpstream({ host, port, timeout: 3000 });
    } catch (err) {
      return refuse(err.code);
    }

    const abort = () => upstream.destroy();
    const onConnectError = err => {
      debug(`error ${err.code}, ${host}:${port}`);
      refuse(err.code);
    };

    client.once('close', abort);
    upstream
      .once('error', onConnectError)
      .once('connect', () => {
        debug('connection established');
        upstream.removeListener('error', onConnectError);
        client.removeListener('close', abort);
        client.write(socks.reply(request, 'success'));

        // the client may be gone already, without having said so yet
        if (client.destroyed) {
          return upstream.destroy();
        }

        relay(client, upstream, outputChannel.createThrottle(), inputChannel.createThrottle());
      });
  };
};
