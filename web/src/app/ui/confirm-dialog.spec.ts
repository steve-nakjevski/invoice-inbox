import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { ask } from './confirm-dialog';

describe('ConfirmDialog', () => {
  const question = { title: 'Delete it?', text: 'It will be gone.', yes: 'Delete' };
  const dialog = () => document.querySelector<HTMLElement>('mat-dialog-container');

  it.each([
    ['Cancel', false],
    ['Delete', true],
  ])('answers "%s" with %s', async (name, expected) => {
    const answered = vi.fn();
    ask(TestBed.inject(MatDialog), question).subscribe(answered);
    await vi.waitFor(() => expect(document.activeElement?.textContent.trim()).toBe('Cancel'));
    await TestBed.inject(ApplicationRef).whenStable();

    expect(dialog()!.querySelector('h2')!.textContent).toBe('Delete it?');
    expect(dialog()!.textContent).toContain('It will be gone.');
    [...dialog()!.querySelectorAll('button')]
      .find((button) => button.textContent.trim() === name)!
      .click();
    await vi.waitFor(() => expect(answered).toHaveBeenCalledExactlyOnceWith(expected));
  });

  it('has another word for no when the question has one', async () => {
    const answered = vi.fn();
    ask(TestBed.inject(MatDialog), { ...question, no: 'Keep it' }).subscribe(answered);
    await vi.waitFor(() => expect(document.activeElement?.textContent.trim()).toBe('Keep it'));
    (document.activeElement as HTMLElement).click();
    await vi.waitFor(() => expect(answered).toHaveBeenCalledExactlyOnceWith(false));
  });

  it('counts closing it as no', async () => {
    const answered = vi.fn();
    ask(TestBed.inject(MatDialog), question).subscribe(answered);
    TestBed.inject(MatDialog).closeAll();
    await vi.waitFor(() => expect(answered).toHaveBeenCalledExactlyOnceWith(false));
  });
});
