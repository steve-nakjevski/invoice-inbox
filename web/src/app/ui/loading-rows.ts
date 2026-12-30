import { Component } from '@angular/core';

/** Empty rows where a list is about to appear. Says nothing to a screen reader: the page does that. */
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
      box-sizing: border-box;
      height: 56px;
      margin-bottom: 6px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
    }

    @keyframes appear {
      from {
        opacity: 0;
      }
    }
  `,
})
export class LoadingRows {}
