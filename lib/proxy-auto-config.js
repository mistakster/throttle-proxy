const http = require('node:http');
const debug = require('./log')('pac');

function getBody(host, port) {
  return `function FindProxyForURL(url, host)
{
  return "SOCKS ${host}:${port}";
}
`;
}

// only characters of host names and addresses may get into the script
const SAFE_HOSTNAME = /^([\w.-]+|\[[\da-f:.]+\])$/i;

// the client has reached us by this name, so it's the right one for the proxy too
function getHostname(req) {
  try {
    const { hostname } = new URL(`http://${req.headers.host}`);

    if (req.headers.host && SAFE_HOSTNAME.test(hostname)) {
      return hostname;
    }
  } catch {
    // not a host name
  }

  const { localAddress } = req.socket;

  return localAddress.includes(':') ? `[${localAddress}]` : localAddress;
}

function send(res, status, type, body) {
  res.writeHead(status, {
    'Content-Length': Buffer.byteLength(body),
    'Content-Type': type
  });
  res.end(body);
}

module.exports = ({ host, port, pacPort }) => {
  const server = http.createServer((req, res) => {
    if (['/', '/wpad.dat', '/proxy.pac'].includes(req.url)) {
      debug('sending pac file');

      return send(res, 200, 'application/x-ns-proxy-autoconfig', getBody(getHostname(req), port));
    }

    debug('sending error');
    send(res, 404, 'text/plain', 'Not found\n');
  });

  server
    .on('error', err => {
      process.stderr.write(`throttle-proxy: the auto-config server failed: ${err.message}\n`);
    })
    .on('listening', () => {
      debug('ready');
    });

  return server.listen(pacPort, host);
};
