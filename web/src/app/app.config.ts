import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';
import { routes } from './app.routes';
import { Session } from './core/session';
import { DATA_PROVIDERS } from './data.providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
    // "Stay" after the browser's Back puts the history back as it was, and does not cut it off.
    provideRouter(routes, withRouterConfig({ canceledNavigationResolution: 'computed' })),
    ...DATA_PROVIDERS,
    provideAppInitializer(() => inject(Session).restore()),
  ],
};
