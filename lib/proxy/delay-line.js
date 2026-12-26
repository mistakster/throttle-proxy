const { Transform } = require('node:stream');

// without a speed limit, this is what stops the memory from filling up
const MIN_CAPACITY_BYTES = 16 * 1024 * 1024;

/**
 * Passes on every chunk, and then the end, a set time after it has arrived. Chunks wait side by side,
 * so the throughput stays the same.
 * @param {Number} delayMs
 * @param {Number} [bytesPerSecond] the speed of the data, to make room for all which is on the way
 * @return {Transform}
 */
module.exports = (delayMs, bytesPerSecond = Infinity) => {
  // twice what arrives during the delay, so that a high speed limit isn't lowered
  const capacity = Number.isFinite(bytesPerSecond)
    ? Math.max(MIN_CAPACITY_BYTES, 2 * bytesPerSecond * delayMs / 1000)
    : MIN_CAPACITY_BYTES;
  const waiting = [];
  let heldBytes = 0;
  let timer = null;
  let resume = null;

  function release() {
    timer = null;

    while (waiting.length && waiting[0].due <= performance.now()) {
      waiting.shift().pass();
    }

    schedule();
  }

  function schedule() {
    if (!timer && waiting.length) {
      timer = setTimeout(release, Math.ceil(waiting[0].due - performance.now()));
    }
  }

  function hold(pass) {
    waiting.push({ due: performance.now() + delayMs, pass });
    schedule();
  }

  return new Transform({
    transform(chunk, encoding, callback) {
      heldBytes += chunk.length;
      hold(() => {
        heldBytes -= chunk.length;
        this.push(chunk);

        if (resume && heldBytes <= capacity) {
          const accept = resume;

          resume = null;
          accept();
        }
      });

      if (heldBytes > capacity) {
        resume = callback;
      } else {
        callback();
      }
    },
    flush(callback) {
      hold(() => callback());
    },
    destroy(err, callback) {
      clearTimeout(timer);
      waiting.length = 0;
      callback(err);
    }
  });
};
