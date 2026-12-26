const { PassThrough, Transform } = require('node:stream');

// data is sent in pieces about the size of a network packet, so that small messages don't wait long
const PACKET = 1460;
// how much lateness of a timer may be made up for, in ms
const SLACK = 10;

/**
 * A speed limit shared by every stream created from it. Streams with data to send take turns.
 */
class Channel {
  constructor(bps) {
    this.bps = bps;
    // at high speeds a piece lasts a millisecond, which is as precise as timers are
    this.pieceSize = Math.max(1, Math.round(Math.max(bps / 1000, Math.min(bps / 10, PACKET))));
    this.queue = [];
    this.freeAt = 0;
    this.timer = null;
  }

  add(job, urgent) {
    if (!this.queue.length && !this.timer) {
      this.freeAt = Math.max(this.freeAt, performance.now() - SLACK);
    }

    if (urgent) {
      this.queue.unshift(job);
    } else {
      this.queue.push(job);
    }

    if (!this.timer) {
      this.run();
    }
  }

  remove(job) {
    const index = this.queue.indexOf(job);

    if (index >= 0) {
      this.queue.splice(index, 1);
    }

    if (!this.queue.length) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  run() {
    this.timer = null;

    const now = performance.now();

    while (this.queue.length && this.freeAt <= now + 1) {
      const job = this.queue.shift();
      const piece = job.chunk.subarray(job.offset, job.offset + this.pieceSize);

      job.offset += piece.length;
      this.freeAt += piece.length / this.bps * 1000;

      if (job.offset < job.chunk.length) {
        this.queue.push(job);
      } else {
        // the callback may bring the next chunk at once, which mustn't happen inside this loop
        process.nextTick(job.done);
      }

      job.stream.push(piece);
    }

    if (this.queue.length) {
      this.timer = setTimeout(() => this.run(), this.freeAt - now);
    }
  }

  createThrottle() {
    if (this.bps === Infinity) {
      return new PassThrough();
    }

    const channel = this;
    let job;
    // a new connection doesn't wait for its turn to send the first piece
    let fresh = true;

    return new Transform({
      transform(chunk, encoding, callback) {
        job = { stream: this, chunk, offset: 0, done: callback };
        channel.add(job, fresh);
        fresh = false;
      },
      destroy(err, callback) {
        channel.remove(job);
        callback(err);
      }
    });
  }
}

module.exports = Channel;
