A SOCKS proxy that limits network speed, for testing on slow connections.

## Run

    docker run --rm -p 127.0.0.1:1080:1080 mistakster/throttle-proxy

Then set `127.0.0.1:1080` as the SOCKS proxy in your network settings.

## Options

Add them after the image name.

    -s, --incoming-speed <n>  max incoming (download) speed, bytes/s (default: 100000)
        --outgoing-speed <n>  max outgoing (upload) speed, bytes/s (default: 100000)
    -d, --delay <n>           delay before connecting, ms (default: 0)
        --latency <n>         round trip time to add, ms (default: 0)
    -v, --verbose             print what the proxy does
    -h, --help                show all options

The proxy has no password. To use it from a phone, publish both ports with
`-p 1080:1080 -p 3128:3128` instead, and only on a network you trust. The
phone's automatic proxy configuration (PAC) URL is `http://<your address>:3128/`.

## Source

https://github.com/mistakster/throttle-proxy
