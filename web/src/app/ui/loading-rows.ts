import { Component } from '@angular/core';

/** Grey bars where a list is about to appear. Says nothing to a screen reader: the page does that. */
@Component({
  selector: 'app-loading-rows',
  template: `<i></i><i></i><i></i><i></i>`,
  host: { 'aria-hidden': 'true' },
  styles: `
    /* Not shown at once: a quick answer would only make it flash. */
    :host {
      display: block;
      padding: 8px 16px;
      animation: appear 300ms 200ms both;
    }

    i {
      display: block;
      height: 16px;
      margin: 24px 0;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-surface-container-high);
    }

    i:nth-child(even) {
      width: 70%;
    }

    @keyframes appear {
      from {
        opacity: 0;
      }
    }
  `,
})
export class LoadingRows {}
