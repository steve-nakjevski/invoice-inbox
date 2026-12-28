import { Routes } from '@angular/router';
import { authGuard, signedOutGuard } from './core/auth.guard';
import { InvoiceList } from './pages/invoice-list/invoice-list';
import { SignIn } from './pages/sign-in/sign-in';
import { Shell } from './shell/shell';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'invoices' },
  { path: 'sign-in', component: SignIn, canActivate: [signedOutGuard] },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [{ path: 'invoices', component: InvoiceList }],
  },
  { path: '**', redirectTo: 'invoices' },
];
