import { Component } from '@angular/core';

/** Empty sheets where a list is about to appear. Says nothing to a screen reader: the page does that. */
@Component({
  selector: 'app-loading-rows',
  template: `<i></i><i></i><i></i><i></i>`,
  host: { 'aria-hidden': 'true' },
  styles: `
    /* Not shown at once: a quick answer would only make it flash. */
    :host {
      display: block;
      padding-top: 38px;
      animation: appear 300ms 200ms both;
    }

    i {
      display: block;
      height: 56px;
      margin-bottom: 6px;
      border-radius: var(--mat-sys-corner-small);
      background: color-mix(in srgb, var(--mat-sys-surface) 55%, transparent);
    }

    @keyframes appear {
      from {
        opacity: 0;
      }
    }
  `,
})
export class LoadingRows {}
