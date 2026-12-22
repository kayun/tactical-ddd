# The image of the landing page and the documentation site (ADR-0010): both
# static Astro builds behind one unprivileged nginx. The landing answers on
# 8080, the docs on 8081; the edge proxy in front picks the port by host.
#
#   docker build -f deploy/site/Dockerfile \
#     --build-arg LANDING_SITE=https://tactical-ddd.example \
#     --build-arg DOCS_SITE=https://doc.tactical-ddd.example \
#     --build-arg ANALYTICS_SCRIPT=https://stats.example/script.js \
#     --build-arg LANDING_ANALYTICS_ID=<id> --build-arg DOCS_ANALYTICS_ID=<id> .
#
# The analytics arguments are optional: without them neither site loads a
# tracker and the content security policy allows no other origin.

FROM node:22-bookworm AS build
WORKDIR /src
ENV HUSKY=0 NX_DAEMON=false NX_NO_CLOUD=true CI=true
COPY . .
RUN npm ci --no-audit --no-fund
ARG LANDING_SITE=https://tactical-ddd.example
ARG DOCS_SITE=https://doc.tactical-ddd.example
ARG ANALYTICS_SCRIPT=
ARG LANDING_ANALYTICS_ID=
ARG DOCS_ANALYTICS_ID=
ENV LANDING_SITE=$LANDING_SITE DOCS_SITE=$DOCS_SITE \
    ANALYTICS_SCRIPT=$ANALYTICS_SCRIPT \
    LANDING_ANALYTICS_ID=$LANDING_ANALYTICS_ID \
    DOCS_ANALYTICS_ID=$DOCS_ANALYTICS_ID
RUN npx nx run-many -t build -p @tactical-ddd/docs @tactical-ddd/landing --skip-nx-cache
# The policy names the origin of the tracker, or nothing without one.
RUN origin="$(node -e 'const s = process.env.ANALYTICS_SCRIPT; process.stdout.write(s ? new URL(s).origin : "")')" \
 && sed "s|__ANALYTICS_ORIGIN__|$origin|g" deploy/site/nginx.conf > /tmp/nginx.conf \
 && ! grep -q __ANALYTICS_ORIGIN__ /tmp/nginx.conf

FROM nginxinc/nginx-unprivileged:1.29.1-alpine AS runtime
COPY --from=build /tmp/nginx.conf /etc/nginx/nginx.conf
COPY deploy/site/site-common.conf /etc/nginx/site-common.conf
COPY --from=build /src/dist/apps/landing /srv/landing
COPY --from=build /src/dist/apps/docs /srv/docs
EXPOSE 8080 8081
USER 101
