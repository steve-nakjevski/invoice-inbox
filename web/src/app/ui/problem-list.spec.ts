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

  const heading = (element: HTMLElement) =>
    element.querySelector('.heading')!.textContent.replace(/\s+/g, ' ').trim();

  it('counts only what blocks the approval, and lists that first', async () => {
    const element = await summary(
      [
        { message: 'A warning.', blocksApproval: false },
        { message: 'A mistake.', blocksApproval: true },
      ],
      false,
    );
    expect(element.getAttribute('role')).toBe('status');
    expect(heading(element)).toBe('1 to fix before you can approve');
    expect([...element.querySelectorAll('li')].map((item) => item.textContent.trim())).toEqual([
      'A mistake.',
      'A warning.',
    ]);
  });

  it('is ready to approve with warnings', async () => {
    const element = await summary([{ message: 'A warning.', blocksApproval: false }], true);
    expect(heading(element)).toBe('Ready to approve');
    expect(element.textContent).toContain('A warning.');
  });

  it('asks to save again after a change', async () => {
    const blocked = await summary([{ message: 'A mistake.', blocksApproval: true }], false, true);
    expect(heading(blocked)).toBe(`1 to fix before you can approve ${again}`);
    expect(heading(await summary([], true, true))).toBe(again);
  });
});
