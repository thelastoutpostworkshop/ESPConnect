# Supply the sibling checkout with --build-context espstub=../ESPStub.
# An empty fallback makes a missing context fail locally.
FROM scratch AS espstub

FROM node:22-alpine AS build
WORKDIR /ESPStub
COPY --from=espstub /package.json /package-lock.json ./
COPY --from=espstub /client/package.json ./client/
COPY --from=espstub /playground/package.json ./playground/
RUN npm ci --workspace=client --omit=dev --ignore-scripts --no-audit --no-fund

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY --from=espstub /client/src /ESPStub/client/src
COPY . .
RUN npm run build

# Stage 2: Serve with nginx
FROM nginx:alpine

# Copy built files from the build stage
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
