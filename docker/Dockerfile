FROM node:26-alpine

LABEL version="3.0.0"
LABEL description="Bandwidth-throttling SOCKS proxy server"
LABEL maintainer="mistakster@gmail.com"

RUN npm install -g --no-audit --no-fund throttle-proxy@3.0.0 \
  && npm cache clean --force

USER node

EXPOSE 1080 3128

# inside a container the proxy must accept connections from outside of it
ENTRYPOINT ["throttle-proxy", "--host", "0.0.0.0"]
