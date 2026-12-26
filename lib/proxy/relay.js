const debug = require('../log')('handler');

// how long a connection closed in one direction may stay silent
const HALF_CLOSED_TIMEOUT_MS = 5 * 60 * 1000;
// time for the last data to leave before the reset which would drop it
const RESET_DELAY_MS = 100;

/**
 * Connects the client with the upstream through the throttles. A regular end is passed on after the data.
 * @param {net.Socket} client
 * @param {net.Socket} upstream
 * @param {Transform} outgoingThrottle
 * @param {Transform} incomingThrottle
 */
module.exports = (client, upstream, outgoingThrottle, incomingThrottle) => {
  let upstreamFailed = false;

  const closeAll = () => {
    upstream.destroy();
    outgoingThrottle.destroy();
    incomingThrottle.destroy();
  };

  const limitSilence = () => {
    [client, upstream].forEach(socket => socket.setTimeout(HALF_CLOSED_TIMEOUT_MS, () => client.destroy()));
  };

  client.once('close', closeAll).once('end', limitSilence);
  upstream.once('end', limitSilence);

  upstream.on('error', err => {
    debug(`upstream failed: ${err.code}`);
    client.unpipe(outgoingThrottle);
    client.resume();
    outgoingThrottle.destroy();

    if (!upstream.readableEnded) {
      // deliver what has arrived, then reset the connection to show that it isn't everything
      upstreamFailed = true;
      upstream.unpipe(incomingThrottle);
      incomingThrottle.end();
    }
  });

  incomingThrottle.on('end', () => {
    if (upstreamFailed) {
      client.write(Buffer.alloc(0), () => setTimeout(() => client.resetAndDestroy(), RESET_DELAY_MS));
    } else {
      client.end();
    }
  });

  client.pipe(outgoingThrottle).pipe(upstream);
  upstream.pipe(incomingThrottle).pipe(client, { end: false });
};
