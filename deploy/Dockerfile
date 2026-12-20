FROM node:24-bookworm-slim
WORKDIR /srv/runwise
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts --cache=/tmp/npm && rm -rf /tmp/npm
COPY apps/api/ apps/api/
COPY packages/validation/ packages/validation/
COPY scripts/ scripts/
COPY src/ src/
COPY supabase/prod-ca-2021.crt supabase/
COPY deploy/health.mjs deploy/
COPY dist/ dist/
USER node
ENV NODE_ENV=production
CMD ["node","apps/api/start.ts"]
