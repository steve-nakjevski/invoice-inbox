import { Component, computed, input } from '@angular/core';

export type IconName =
  | 'blocking'
  | 'warning'
  | 'ok'
  | 'info'
  | 'upload'
  | 'back'
  | 'next'
  | 'open'
  | 'remove'
  | 'chevron'
  | 'inbox';

const circle = 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z';

const paths: Record<IconName, string> = {
  blocking: `${circle}M12 7.5v5.5m0 3.2v.1`,
  warning: 'M12 4 21 19.5H3zM12 10v4.5m0 2.4v.1',
  ok: 'm5 12.5 4.5 4.5L19 7.5',
  info: `${circle}M12 11v5.5m0-9v.1`,
  upload: 'M12 16V5m0 0L7.5 9.5M12 5l4.5 4.5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3',
  back: 'M19 12H5m6-6-6 6 6 6',
  next: 'M5 12h14m-6-6 6 6-6 6',
  open: 'M13.5 5H19v5.5M19 5l-8 8M10 6H6.5A1.5 1.5 0 0 0 5 7.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V14',
  remove: 'm7 7 10 10M17 7 7 17',
  chevron: 'm9 6 6 6-6 6',
  inbox:
    'M4 13.5 6.4 6.3A2 2 0 0 1 8.3 5h7.4a2 2 0 0 1 1.9 1.3L20 13.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm0 0h4.5a3.5 3.5 0 0 0 7 0H20',
};

/** A line drawing in the colour of the text around it. Says nothing by itself: the text next to it does. */
@Component({
  selector: 'app-icon',
  template: `
    <svg viewBox="0 0 24 24" [attr.width]="size()" [attr.height]="size()">
      <path [attr.d]="path()" />
    </svg>
  `,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host {
      display: inline-flex;
      flex-shrink: 0;
    }

    svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(18);

  protected readonly path = computed(() => paths[this.name()]);
}
