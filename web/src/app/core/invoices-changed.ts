import { InjectionToken } from '@angular/core';
import { Subject } from 'rxjs';

/**
 * Tells the open list to load again. For the whole app: whatever changed an invoice may have been left. Then it names
 * the invoice, for the page that has it open by now.
 */
export const INVOICES_CHANGED = new InjectionToken<Subject<string | void>>('INVOICES_CHANGED', {
  providedIn: 'root',
  factory: () => new Subject(),
});
