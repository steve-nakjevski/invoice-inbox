FROM node:24-alpine AS build
WORKDIR /source

# Installed first, so the packages are downloaded again only when the lock file changes.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npx ng build

FROM nginx:1.30.9-alpine
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /source/dist/web/browser /source/dist/web/3rdpartylicenses.txt /usr/share/nginx/html/
EXPOSE 8080
