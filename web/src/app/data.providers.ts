import { Provider } from '@angular/core';
import { HttpSession } from './core/http-session';
import { Session } from './core/session';

/** Where the app gets its data from. */
export const DATA_PROVIDERS: Provider[] = [{ provide: Session, useClass: HttpSession }];
