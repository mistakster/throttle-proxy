const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { describe, it } = require('node:test');
const { packageRoot } = require('./helpers');

describe('Logging', () => {
  for (const [value, shown] of [['*', true], ['throttle-proxy:*', true], ['throttle-proxy:pac', false], ['other', false]]) {
    it(`should ${shown ? '' : 'not '}print "server" messages with DEBUG=${value}`, () => {
      const { stderr } = spawnSync(process.execPath, ['-e', 'require("./lib/log")("server")("seen")'], {
        cwd: packageRoot,
        encoding: 'utf8',
        env: { ...process.env, DEBUG: value }
      });

      assert.equal(stderr.includes('seen'), shown);
    });
  }
});
