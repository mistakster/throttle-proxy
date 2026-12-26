const { Transform } = require('node:stream');

/**
 * A speed limit shared by every stream created from it
 */
class Channel {
  constructor(bps) {
    this.bps = bps;
    // pieces of a tenth of a second keep the flow smooth and let connections take turns
    this.pieceSize = Math.max(1, Math.round(bps / 10));
    this.freeAt = 0;
  }

  /**
   * Books time to send a number of bytes
   * @return {number} how long to wait before sending them, in ms
   */
  reserve(bytes) {
    const now = performance.now();
    const start = Math.max(now, this.freeAt);

    this.freeAt = start + bytes / this.bps * 1000;

    return start - now;
  }

  createThrottle() {
    const channel = this;
    let timer;

    return new Transform({
      transform(chunk, encoding, callback) {
        let offset = 0;
        const next = () => {
          if (offset >= chunk.length) {
            return callback();
          }

          const piece = chunk.subarray(offset, offset + channel.pieceSize);
          const send = () => {
            this.push(piece);
            next();
          };
          const wait = channel.reserve(piece.length);

          offset += piece.length;

          if (wait > 0) {
            timer = setTimeout(send, wait);
          } else {
            send();
          }
        };

        next();
      },
      destroy(err, callback) {
        clearTimeout(timer);
        callback(err);
      }
    });
  }
}

module.exports = Channel;
