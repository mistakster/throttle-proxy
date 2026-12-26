FROM node:26-alpine

LABEL version="2.3.2"
LABEL description="Throttle HTTP/HTTPS/SOCKS proxy server"
LABEL maintainer="mistakster@gmail.com"

RUN npm install -g --no-audit --no-fund throttle-proxy@2.3.2 \
  && npm cache clean --force

USER node

EXPOSE 1080 3128

ENTRYPOINT ["throttle-proxy"]
