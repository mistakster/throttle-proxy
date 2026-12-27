const debug = require('../log')('handler');

// how long a connection closed in one direction may stay silent
const HALF_CLOSED_TIMEOUT_MS = 5 * 60 * 1000;
// time for the last data to leave before the reset which would drop it
const RESET_DELAY_MS = 100;

const chain = streams => streams.reduce((source, next) => source.pipe(next));

/**
 * Connects the client with the upstream through the streams of each direction.
 * A regular end is passed on after the data.
 * @param {net.Socket} client
 * @param {net.Socket} upstream
 * @param {Transform[]} outgoing
 * @param {Transform[]} incoming
 */
module.exports = (client, upstream, outgoing, incoming) => {
  const outgoingEntry = outgoing[0];
  const incomingEntry = incoming[0];
  const incomingExit = incoming[incoming.length - 1];
  let upstreamFailed = false;

  const closeAll = () => {
    upstream.destroy();
    [...outgoing, ...incoming].forEach(stream => stream.destroy());
  };

  const limitSilence = () => {
    [client, upstream].forEach(socket => socket.setTimeout(HALF_CLOSED_TIMEOUT_MS, () => client.destroy()));
  };

  client.once('close', closeAll).once('end', limitSilence);
  upstream.once('end', limitSilence);

  upstream.on('error', err => {
    debug(`upstream failed: ${err.code}`);
    client.unpipe(outgoingEntry);
    client.resume();
    outgoing.forEach(stream => stream.destroy());

    if (!upstream.readableEnded) {
      // deliver what has arrived, then reset the connection to show that it isn't everything
      upstreamFailed = true;
      upstream.unpipe(incomingEntry);
      incomingEntry.end();
    }
  });

  incomingExit.on('end', () => {
    if (upstreamFailed) {
      client.write(Buffer.alloc(0), () => setTimeout(() => client.resetAndDestroy(), RESET_DELAY_MS));
    } else {
      client.end();
    }
  });

  chain([client, ...outgoing, upstream]);
  chain([upstream, ...incoming]).pipe(client, { end: false });
};
