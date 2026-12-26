const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { describe, it } = require('node:test');
const { once } = require('node:events');
const { packageRoot } = require('./helpers');

const startPacServer = require(path.join(packageRoot, 'lib/pac-server'));

describe('PAC server', () => {
  it('should not copy an unsafe Host header into the PAC file', async t => {
    const server = startPacServer({ host: '127.0.0.1', port: 1080, pacPort: 0 });

    t.after(() => server.close());
    await once(server, 'listening');

    const body = await new Promise(resolve => http.get({
      port: server.address().port,
      path: '/proxy.pac',
      headers: { host: 'x";return"DIRECT' }
    }, response => {
      let text = '';

      response.on('data', data => { text += data; }).on('end', () => resolve(text));
    }));

    assert.ok(body.includes('return "SOCKS 127.0.0.1:1080";'), body);
  });
});
