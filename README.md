# Bandwidth-throttling SOCKS proxy server

Sometimes you need to reduce network bandwidth in development environment.
The simplest way to do this is setup a proxy server and route all network
traffic to it.

Throttle proxy is a SOCKS proxy, so it handles all kinds of TCP traffic.
It has no runtime dependencies and requires Node.js 22 or later.

## Installation and Usage

I recommend installing throttle-proxy globally. You can do so using npm:

    $ npm install -g throttle-proxy
    
After that, you can run throttle-proxy like this:

    $ throttle-proxy

And the last step is to set `127.0.0.1:1080` as the SOCKS proxy server in the
network preferences.
See an example of macOS preference panel below. Actually, there are
similar settings in Windows and Linux as well. 

![macOS network preferences](images/macos-network-prefs.png)

**The proxy accepts connections only from your own machine.** To use it from a
phone or another computer, start it with `throttle-proxy --host 0.0.0.0`. It has
no password, so do that only on a network you trust.

The proxy has a PAC server for “Automatic Proxy Configuration” (PAC). It’s the
only way to set up SOCKS proxy on iOS.

![iOS WiFi config](images/ios-wifi-config.png)
![iOS PAC settings](images/ios-pac-settings.png)

Open the following panel

    Settings -> WiFi -> HTTP Proxy

select “Automatic” and enter `http://<your address>:3128/` in the URL field, as
in the screenshots above. 3128 is the PAC server port, see `--pac-port`.

## Options

Run `throttle-proxy --help` to see the following overview of the options:

```text
  Usage: throttle-proxy [options]

  Options:

    -p, --port <n>              port to listen on (default: 1080)
    -s, --incoming-speed <n>    max incoming (download) speed, bytes/s (default: 100000)
        --outgoing-speed <n>    max outgoing (upload) speed, bytes/s (default: 100000)
    -d, --delay <n>             delay before connecting (ms) (default: 0)
        --latency <n>           round trip time to add (ms) (default: 0)
        --pac-port <n>          PAC server port, 0 turns it off (default: 3128)
        --host <address>        address to listen on (default: 127.0.0.1)
    -v, --verbose               print what the proxy does
    -V, --version               output the version number
    -h, --help                  output usage information
```

## Docker

You can run proxy using Docker image

    docker run -d -p 127.0.0.1:1080:1080 mistakster/throttle-proxy

Use `-p 1080:1080 -p 3128:3128` to reach it from other devices, on a network you trust.

## Slow connections and distant servers

`--latency` acts like a distant server: every trip there and back takes that much longer. `--delay`
makes you wait once, when a connection opens. The speed stays the same with either.

Two requests over one connection, to a server which answers at once:

```
                0              300            600            900 ms
                |              |              |              |
--delay 300     [--- wait ----]
                               ^ answers 1 and 2

--latency 300   [-- connect --][- request 1 -][- request 2 -]
                                              ^ answer 1     ^ answer 2
```

The speed limit is shared by all connections. Small messages don't wait behind large
downloads.

## Advanced usage

The proxy can be used as a regular Node.js module. It starts the SOCKS proxy
only, without the PAC server, and returns a `net.Server`:

```javascript
const proxy = require('throttle-proxy');

const server = proxy({
  host: '127.0.0.1',
  port: 1080,
  incomingSpeed: 100000,
  outgoingSpeed: 100000,
  delay: 0,
  latency: 0
});

```

## History

### 3.1.0

- Added `--latency` to add round trip time
- Small messages don't wait behind large transfers on established connections
- Data is sent in pieces of up to 1448 bytes, which fit a network packet
- Fixed data arriving in bursts on Linux (Nagle's algorithm is turned off)

### 3.0.0

- *[breaking]* The proxy and the PAC server listen on `127.0.0.1` by default; use `--host` to change it
- *[breaking]* Node.js 22 or later is required
- *[breaking]* The Docker image passes `--host 0.0.0.0`
- Removed all runtime dependencies
- Fixed dropped requests which arrive in several packets or together with data
- Fixed connections left open after one side was reset
- A client can stop sending and still receive the answer
- Invalid option values are reported instead of being replaced with defaults
- The module throws if it cannot listen and there's no `error` listener
- The PAC file has the real port when `--port 0` is used
- Extra command line arguments are rejected
- Removed the unused Windows script from `bin`
- Renamed internal modules; only `require('throttle-proxy')` is supported
- Small messages no longer wait for long pieces of other downloads
- Connections which never send a request are closed after 30 seconds, and silent half-closed ones after 5 minutes

### 2.3.2

- Fixed dropped connections when used as a module without speed options
- Fixed the process not exiting after the server is closed
- Fixed the server ignoring `SIGINT` and `SIGTERM` in Docker
- Moved the Docker image to Node 26 and an unprivileged user

### 2.3.0

> 2018-10-05

- Added verbosity flag

### 2.2.0

> 2018-04-11

- Fixed wrong in/out throttles

### 2.1.0

> 2018-04-08

- Added proxy auto-config

### 2.0.0

> 2018-04-06

- Rewrote it as a SOCKS-proxy to allow handle all kind of traffic
- Implemented global speed limiter correctly

### 1.0.0

> 2018-04-04

- Have frozen development of the HTTP proxy 

### 0.8.0

> 2018-02-01

- Added external proxy support

### 0.7.0

> 2016-03-01

- Added `--help` option

### 0.6.0

> 2015-12-17

- Added `--delay` option

### 0.5.0

> 2015-09-24

- Implemented a hacky global speed limiter

### 0.4.2

> 2013-12-18

- Made a cosmetic refactoring

### 0.4.1

> 2013-09-11

- Fixed incorrect file mode

### 0.4.0

> 2013-08-27

- Introduced outgoing throttle

### 0.3.0

> 2013-08-08

- Added `--skip` option

### 0.2.1

> 2013-07-31

- Fixed documentation

### 0.2.0

> 2013-04-24

- Made a small refactoring

### 0.1.0

> 2013-04-22

- Made initial release

## Licence

MIT
