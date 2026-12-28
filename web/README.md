# Web app

This folder holds the web app of Invoice Inbox, built with Angular.

To start the app, follow the [README in the repository folder](../README.md). It uses Docker Compose.

## Tests

You need [Node.js](https://nodejs.org/). In the `web` folder, install the packages once:

```
npm ci
```

Then, in the `web` folder, run the tests:

```
npx ng test --watch=false
```

## Build

In the `web` folder, after `npm ci`:

```
npx ng build
```
