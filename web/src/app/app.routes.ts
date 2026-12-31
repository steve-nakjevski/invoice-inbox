import { Routes, withRouterConfig } from '@angular/router';
import { authGuard, signedOutGuard } from './core/auth.guard';
// Only the type: the page itself is loaded when needed.
import type { InvoiceReview } from './pages/invoice-review/invoice-review';

/** "Stay" after the browser's Back puts the history back as it was, and does not cut it off. */
export const routerOptions = withRouterConfig({ canceledNavigationResolution: 'computed' });

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'invoices' },
  {
    path: 'sign-in',
    title: 'Sign in · Invoice Inbox',
    loadComponent: () => import('./pages/sign-in/sign-in').then((m) => m.SignIn),
    canActivate: [signedOutGuard],
  },
  {
    path: '',
    // Loaded when needed: the sign-in page does without it, and the first download stays small.
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    canActivate: [authGuard],
    children: [
      {
        path: 'invoices',
        title: 'Invoices · Invoice Inbox',
        loadComponent: () => import('./pages/invoice-list/invoice-list').then((m) => m.InvoiceList),
      },
      {
        path: 'invoices/:id',
        title: 'Review invoice · Invoice Inbox',
        data: { wide: true },
        canDeactivate: [(page: InvoiceReview) => page.mayLeave()],
        loadComponent: () =>
          import('./pages/invoice-review/invoice-review').then((m) => m.InvoiceReview),
      },
    ],
  },
  { path: '**', redirectTo: 'invoices' },
];
