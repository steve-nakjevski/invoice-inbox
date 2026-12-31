import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Session } from './session';
import { UnsavedChanges } from './unsaved-changes';

describe('UnsavedChanges', () => {
  const email = signal<string | null>(null);
  let unsaved: UnsavedChanges;

  beforeEach(() => {
    email.set('demo@example.com');
    TestBed.configureTestingModule({ providers: [{ provide: Session, useValue: { email } }] });
    unsaved = TestBed.inject(UnsavedChanges);
  });

  afterEach(() => TestBed.inject(MatDialog).closeAll());

  const dialogs = () => [...document.querySelectorAll<HTMLElement>('mat-dialog-container')];

  function mayLeave() {
    const answered = vi.fn();
    unsaved.mayLeave().subscribe(answered);
    return answered;
  }

  async function answer(name: string): Promise<void> {
    await vi.waitFor(() => expect(document.activeElement?.textContent.trim()).toBe('Stay'));
    [...dialogs()[0].querySelectorAll('button')]
      .find((button) => button.textContent.trim() === name)!
      .click();
    await vi.waitFor(() => expect(dialogs()).toEqual([]));
  }

  it('asks nothing when nobody watches, nothing has changed, or the page is gone', () => {
    expect(mayLeave()).toHaveBeenCalledExactlyOnceWith(true);
    unsaved.watch(() => false);
    expect(mayLeave()).toHaveBeenCalledExactlyOnceWith(true);
    unsaved.watch(() => true);
    unsaved.forget();
    expect(mayLeave()).toHaveBeenCalledExactlyOnceWith(true);
    expect(dialogs()).toEqual([]);
  });

  it.each([
    ['Stay', false],
    ['Leave', true],
  ])('asks before changes are lost, and answers "%s" with %s', async (name, expected) => {
    unsaved.watch(() => true);
    const answered = mayLeave();
    expect(answered).not.toHaveBeenCalled();
    await answer(name);
    expect(dialogs()).toEqual([]);
    expect(answered).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('says what is lost', async () => {
    unsaved.watch(() => true);
    mayLeave();
    await vi.waitFor(() => expect(dialogs()[0].textContent).toContain('Leave without saving?'));
    expect(dialogs()[0].textContent).toContain('Your changes to this invoice are lost.');
  });

  it('asks only once at a time, and gives everybody the answer', async () => {
    unsaved.watch(() => true);
    const [first, second] = [mayLeave(), mayLeave()];
    await vi.waitFor(() => expect(dialogs()).toHaveLength(1));
    await answer('Leave');
    expect(first).toHaveBeenCalledExactlyOnceWith(true);
    expect(second).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('asks again after "Stay"', async () => {
    unsaved.watch(() => true);
    mayLeave();
    await answer('Stay');
    const again = mayLeave();
    await answer('Leave');
    expect(again).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('takes the question away when the session ends, and nobody has agreed', async () => {
    unsaved.watch(() => true);
    const answered = mayLeave();
    await vi.waitFor(() => expect(dialogs()).toHaveLength(1));
    email.set(null);
    await vi.waitFor(() => expect(dialogs()).toEqual([]));
    expect(answered).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('asks nobody who is signed out: there is nothing left to save with', () => {
    unsaved.watch(() => true);
    email.set(null);
    expect(mayLeave()).toHaveBeenCalledExactlyOnceWith(true);
  });
});
