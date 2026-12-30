FROM node:24-alpine AS build
WORKDIR /source

# Installed first, so the packages are downloaded again only when the lock file changes.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npx ng build

FROM nginx:1.30.9-alpine
# nginx runs as an ordinary user, who has to write its settings, process number and temporary files.
RUN chown -R nginx:nginx /etc/nginx/conf.d /var/cache/nginx /run
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /source/dist/web/browser /source/dist/web/3rdpartylicenses.txt /usr/share/nginx/html/
USER nginx
EXPOSE 8080
