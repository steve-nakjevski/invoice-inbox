import { TestBed } from '@angular/core/testing';
import { Note } from './problem-note';
import { ProblemList } from './problem-list';

describe('ProblemList', () => {
  const again = 'Save your changes to check them again.';

  async function summary(problems: Note[], ready: boolean, unsaved = false): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(ProblemList);
    fixture.componentRef.setInput('problems', problems);
    fixture.componentRef.setInput('ready', ready);
    fixture.componentRef.setInput('unsaved', unsaved);
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  const text = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();
  const heading = (element: HTMLElement) => text(element.querySelector('.heading')!);

  it('counts only what blocks the approval, and lists that first', async () => {
    const element = await summary(
      [
        { title: 'New supplier', message: 'A note.', level: 'note' },
        { title: 'Total is missing', message: 'A mistake.', level: 'blocking' },
        { message: 'A refusal.', level: 'blocking' },
      ],
      false,
    );
    expect(element.getAttribute('role')).toBe('status');
    expect(heading(element)).toBe('2 to fix before you can approve');
    expect([...element.querySelectorAll('li')].map(text)).toEqual([
      'Total is missing. A mistake.',
      'A refusal.',
      'New supplier. A note.',
    ]);
  });

  it('is ready to approve with warnings', async () => {
    const element = await summary([{ message: 'A warning.', level: 'warning' }], true);
    expect(heading(element)).toBe('Ready to approve');
    expect(element.textContent).toContain('A warning.');
  });

  it('asks to save again after a change', async () => {
    const blocked = await summary([{ message: 'A mistake.', level: 'blocking' }], false, true);
    expect(heading(blocked)).toBe(`1 to fix before you can approve ${again}`);
    expect(heading(await summary([], true, true))).toBe(again);
  });
});
