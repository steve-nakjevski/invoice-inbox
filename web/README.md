# Web app

This folder holds the web app of Invoice Inbox, built with Angular.

To start the app, follow the [README in the repository folder](../README.md). It uses Docker Compose.

## Before you start

You need [Node.js](https://nodejs.org/): 22.22.3 or later, 24.15 or later, or 26 and later. In the `web` folder, install the packages once:

```
npm ci
```

## Demo

The public demo needs no server: the sample invoices and your changes stay in the browser. In the `web` folder:

```
npx ng serve --configuration demo
```

Then open `http://localhost:4200`.

## Tests

In the `web` folder, run the tests:

```
npx ng test --watch=false
```

The walk-through opens the demo in a real browser, corrects an invoice, approves it and goes on to the next one. In the `web` folder, install the browser once:

```
npx playwright install chromium
```

Then, in the `web` folder:

```
npm run e2e
```

It starts the demo itself, and takes the picture `docs/screenshot.png` again.

## Build

In the `web` folder:

```
npx ng build
```
