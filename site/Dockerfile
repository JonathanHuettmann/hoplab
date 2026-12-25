# Website of the project. Build in this folder: docker build -t hoplab-site .
FROM node:22-alpine AS build
WORKDIR /site
COPY . .
ARG SITE_URL
ARG REPO_URL
RUN node build.mjs

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /site/dist /srv
