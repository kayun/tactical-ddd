# The image of the landing page and the documentation site (ADR-0010): both
# static Astro builds behind one unprivileged nginx. The landing answers on
# 8080, the docs on 8081; the edge proxy in front picks the port by host.
#
#   docker build -f deploy/site/Dockerfile \
#     --build-arg LANDING_SITE=https://tactical-ddd.example \
#     --build-arg DOCS_SITE=https://doc.tactical-ddd.example .

FROM node:22-bookworm AS build
WORKDIR /src
ENV HUSKY=0 NX_DAEMON=false NX_NO_CLOUD=true CI=true
COPY . .
RUN npm ci --no-audit --no-fund
ARG LANDING_SITE=https://tactical-ddd.example
ARG DOCS_SITE=https://doc.tactical-ddd.example
ENV LANDING_SITE=$LANDING_SITE DOCS_SITE=$DOCS_SITE
RUN npx nx run-many -t build -p @tactical-ddd/docs @tactical-ddd/landing --skip-nx-cache

FROM nginxinc/nginx-unprivileged:1.29.1-alpine AS runtime
COPY deploy/site/nginx.conf /etc/nginx/nginx.conf
COPY deploy/site/site-common.conf /etc/nginx/site-common.conf
COPY --from=build /src/dist/packages/landing /srv/landing
COPY --from=build /src/dist/packages/docs /srv/docs
EXPOSE 8080 8081
USER 101
