# One image for the web, the worker and the one-off scripts: they always run the same version.
FROM node:24-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG VERSION=unknown
# The build loads the code but never connects to anything, so the environment only has to look right.
RUN DATABASE_URL=postgres://build@localhost/build APP_URL=http://localhost AUTH_SECRET=only-for-the-build-only-for-the-build \
    COMPANY_EMAIL_DOMAIN=localhost SMTP_URL=smtp://localhost MAIL_FROM=build@localhost \
    STANDALONE=1 VERSION=$VERSION NEXT_TELEMETRY_DISABLED=1 pnpm build \
 && node deploy/bundle.mjs

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 STORAGE_DIR=/storage
RUN mkdir /storage && chown node:node /storage
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "server.js"]
