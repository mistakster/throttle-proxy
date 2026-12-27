const relay = require('./relay');
const createDelayLine = require('./delay-line');
const debug = require('../log')('handler');
const socks = require('./socks');
const SpeedLimiter = require('./speed-limiter');
const createUpstream = require('./upstream');

const CONNECT_TIMEOUT_MS = 3000;

module.exports = options => {
  const incomingLimiter = new SpeedLimiter(options.incomingSpeed);
  const outgoingLimiter = new SpeedLimiter(options.outgoingSpeed);

  // one direction of a connection: the speed limit, then the way to the other end
  const createPath = limiter => (options.latency
    ? [limiter.createThrottle(), createDelayLine(options.latency / 2, limiter.bytesPerSecond)]
    : [limiter.createThrottle()]);

  return (client, request) => {
    const { version, command, host, port, error } = request;
    const refuse = status => {
      debug(`refusing: ${status}`);
      client.resume();
      client.end(socks.buildReply(request, status), () => client.destroy());
    };

    if (error) {
      return refuse(error);
    }

    // only "CONNECT" command is supported
    if (command !== socks.CONNECT) {
      return refuse('commandNotSupported');
    }

    if (!port || !host) {
      return refuse('failure');
    }

    debug(`SOCKS${version}, connect to ${host}:${port}`);

    let upstream;

    try {
      upstream = createUpstream({ host, port, connectTimeoutMs: CONNECT_TIMEOUT_MS });
    } catch (err) {
      return refuse(err.code);
    }

    let replyTimer;
    const abort = () => {
      clearTimeout(replyTimer);
      upstream.destroy();
    };
    // the client learns the outcome a round trip later, as it would from a distant server
    const afterRoundTrip = reply => {
      if (options.latency) {
        replyTimer = setTimeout(reply, options.latency);
      } else {
        reply();
      }
    };
    const onConnectError = err => {
      debug(`error ${err.code}, ${host}:${port}`);
      afterRoundTrip(() => refuse(err.code));
    };
    const onConnected = () => {
      // it may have failed while the reply was waiting
      if (upstream.destroyed) {
        return refuse(upstream.errored?.code);
      }

      client.removeListener('close', abort);
      client.write(socks.buildReply(request, 'success'));

      // the client may be gone already, without having said so yet
      if (client.destroyed) {
        return upstream.destroy();
      }

      relay(client, upstream, createPath(outgoingLimiter), createPath(incomingLimiter));
    };

    client.once('close', abort);
    upstream
      .once('error', onConnectError)
      .once('connect', () => {
        debug('connection established');
        upstream.removeListener('error', onConnectError);
        // until the relay takes over, a failure shows in the state of the socket
        upstream.on('error', err => debug(`upstream failed: ${err.code}`));
        afterRoundTrip(onConnected);
      });
  };
};
