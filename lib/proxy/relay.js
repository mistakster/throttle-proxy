const debug = require('../log')('handler');

// how long a connection closed in one direction may stay silent, in ms
const HALF_CLOSED_TIMEOUT = 5 * 60 * 1000;

/**
 * Connects the client with the upstream through the throttles. A regular end is passed on after the data.
 * @param {net.Socket} client
 * @param {net.Socket} upstream
 * @param {Transform} upload
 * @param {Transform} download
 */
module.exports = (client, upstream, upload, download) => {
  let broken = false;

  const closeAll = () => {
    upstream.destroy();
    upload.destroy();
    download.destroy();
  };

  const limitSilence = () => {
    [client, upstream].forEach(socket => socket.setTimeout(HALF_CLOSED_TIMEOUT, () => client.destroy()));
  };

  client.once('close', closeAll).once('end', limitSilence);
  upstream.once('end', limitSilence);

  upstream.on('error', err => {
    debug(`upstream failed: ${err.code}`);
    client.unpipe(upload);
    client.resume();
    upload.destroy();

    if (!upstream.readableEnded) {
      // deliver what has arrived, then reset the connection to show that it isn't everything
      broken = true;
      upstream.unpipe(download);
      download.end();
    }
  });

  download.on('end', () => {
    if (broken) {
      client.write(Buffer.alloc(0), () => setTimeout(() => client.resetAndDestroy(), 100));
    } else {
      client.end();
    }
  });

  client.pipe(upload).pipe(upstream);
  upstream.pipe(download).pipe(client, { end: false });
};
