const http = require('node:http');
const debug = require('./log')('pac');

function buildPacScript(host, port) {
  return `function FindProxyForURL(url, host)
{
  return "SOCKS ${host}:${port}";
}
`;
}

const PAC_PATHS = ['/', '/wpad.dat', '/proxy.pac'];

// only characters of host names and addresses may get into the script
const SAFE_HOSTNAME = /^([\w.-]+|\[[\da-f:.]+\])$/i;

// the client has reached us by this name, so it's the right one for the proxy too
function getProxyHostname(req) {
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

module.exports = function startPacServer({ host, port, pacPort }) {
  const server = http.createServer((req, res) => {
    if (PAC_PATHS.includes(req.url)) {
      debug('sending the PAC file');

      return send(res, 200, 'application/x-ns-proxy-autoconfig', buildPacScript(getProxyHostname(req), port));
    }

    debug(`not found: ${req.url}`);
    send(res, 404, 'text/plain', 'Not found\n');
  });

  server
    .on('error', err => {
      process.stderr.write(`throttle-proxy: the PAC server failed: ${err.message}\n`);
    })
    .on('listening', () => {
      debug('ready');
    });

  return server.listen(pacPort, host);
};
