import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';

/** Sends a signed-out visitor to the sign-in page. */
export const authGuard: CanActivateFn = () =>
  inject(Session).email() !== null || inject(Router).parseUrl('/sign-in');

/** Sends a visitor who is already signed in to the invoices. */
export const signedOutGuard: CanActivateFn = () =>
  inject(Session).email() === null || inject(Router).parseUrl('/invoices');
