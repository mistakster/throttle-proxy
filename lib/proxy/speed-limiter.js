const { PassThrough, Transform } = require('node:stream');

// data is sent in pieces which fit a network packet with TCP timestamps, so that nothing waits long
const PACKET_BYTES = 1448;
// how much lateness of a timer may be made up for
const MAX_CATCH_UP_MS = 10;
// timers aren't more precise than this
const TIMER_PRECISION_MS = 1;

/**
 * A speed limit shared by every stream created from it. Streams with data to send take turns.
 * Small chunks have a queue of their own, which takes turns with the queue of the large ones.
 */
class SpeedLimiter {
  constructor(bytesPerSecond) {
    this.bytesPerSecond = bytesPerSecond;
    // at high speeds a piece lasts a millisecond, which is as precise as timers are
    this.pieceSize = Math.max(1, Math.round(Math.max(bytesPerSecond / 1000, Math.min(bytesPerSecond / 10, PACKET_BYTES))));
    this.queue = [];
    this.smallQueue = [];
    this.isSmallTurn = true;
    this.freeAt = 0;
    this.timer = null;
  }

  get isIdle() {
    return !this.queue.length && !this.smallQueue.length;
  }

  add(job, urgent) {
    if (this.isIdle && !this.timer) {
      this.freeAt = Math.max(this.freeAt, performance.now() - MAX_CATCH_UP_MS);
    }

    // a chunk which fits in one piece is likely a message which somebody waits for
    if (job.chunk.length <= this.pieceSize) {
      this.smallQueue.push(job);
    } else if (urgent) {
      this.queue.unshift(job);
    } else {
      this.queue.push(job);
    }

    if (!this.timer) {
      this.run();
    }
  }

  remove(job) {
    for (const queue of [this.queue, this.smallQueue]) {
      const index = queue.indexOf(job);

      if (index >= 0) {
        queue.splice(index, 1);
      }
    }

    if (this.isIdle) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  // taking turns, so that a flood of small messages leaves half of the speed to the rest
  next() {
    const useSmall = this.smallQueue.length && (this.isSmallTurn || !this.queue.length);

    this.isSmallTurn = !useSmall;

    return useSmall ? this.smallQueue.shift() : this.queue.shift();
  }

  run() {
    this.timer = null;

    const now = performance.now();

    while (!this.isIdle && this.freeAt <= now + TIMER_PRECISION_MS) {
      const job = this.next();
      const piece = job.chunk.subarray(job.offset, job.offset + this.pieceSize);

      job.offset += piece.length;
      this.freeAt += piece.length / this.bytesPerSecond * 1000;

      if (job.offset < job.chunk.length) {
        this.queue.push(job);
      } else {
        // the callback may bring the next chunk at once, which mustn't happen inside this loop
        process.nextTick(job.done);
      }

      job.stream.push(piece);
    }

    if (!this.isIdle) {
      this.timer = setTimeout(() => this.run(), this.freeAt - now);
    }
  }

  createThrottle() {
    if (this.bytesPerSecond === Infinity) {
      return new PassThrough();
    }

    const limiter = this;
    let job;
    // a new connection doesn't wait for its turn to send the first piece
    let isFirstChunk = true;

    return new Transform({
      transform(chunk, encoding, callback) {
        job = { stream: this, chunk, offset: 0, done: callback };
        limiter.add(job, isFirstChunk);
        isFirstChunk = false;
      },
      destroy(err, callback) {
        limiter.remove(job);
        callback(err);
      }
    });
  }
}

module.exports = SpeedLimiter;
