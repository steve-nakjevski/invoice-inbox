import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { routerOptions, routes } from './app.routes';
import { Session } from './core/session';
import { DATA_PROVIDERS } from './data.providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
    provideRouter(routes, routerOptions),
    ...DATA_PROVIDERS,
    provideAppInitializer(() => inject(Session).restore()),
  ],
};
