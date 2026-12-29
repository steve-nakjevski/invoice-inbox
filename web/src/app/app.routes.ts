import { Routes } from '@angular/router';
import { authGuard, signedOutGuard } from './core/auth.guard';
import { InvoiceList } from './pages/invoice-list/invoice-list';
import { SignIn } from './pages/sign-in/sign-in';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'invoices' },
  { path: 'sign-in', component: SignIn, canActivate: [signedOutGuard] },
  {
    path: '',
    // Loaded when needed: the sign-in page does without it, and the first download stays small.
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    canActivate: [authGuard],
    children: [{ path: 'invoices', component: InvoiceList }],
  },
  { path: '**', redirectTo: 'invoices' },
];
