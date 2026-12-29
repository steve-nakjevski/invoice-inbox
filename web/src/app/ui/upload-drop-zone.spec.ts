import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UploadDropZone } from './upload-drop-zone';

describe('UploadDropZone', () => {
  const pdf = new File(['%PDF-1.7'], 'invoice.pdf', { type: 'application/pdf' });
  let fixture: ComponentFixture<UploadDropZone>;
  let page: HTMLElement;
  let chosen: File[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(UploadDropZone);
    page = fixture.nativeElement;
    chosen = [];
    fixture.componentInstance.fileChosen.subscribe((file) => chosen.push(file));
    await fixture.whenStable();
  });

  const input = () => page.querySelector<HTMLInputElement>('input[type=file]')!;
  const zone = () => page.querySelector<HTMLElement>('label')!;

  function drag(type: 'dragover' | 'dragleave' | 'drop', files: File[]): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files, types: files.length > 0 ? ['Files'] : [] } });
    zone().dispatchEvent(event);
    return event;
  }

  function browse(...files: File[]): void {
    Object.defineProperty(input(), 'files', { value: files, configurable: true });
    input().dispatchEvent(new Event('change'));
  }

  it('has a named file input that offers PDF files', () => {
    expect(input().accept).toBe('application/pdf');
    expect(input().labels![0].textContent).toContain('Drop a PDF here');
  });

  it('hands on a dropped PDF, and the browser does not open it', () => {
    expect(drag('dragover', [pdf]).defaultPrevented).toBe(true);
    expect(drag('drop', [pdf]).defaultPrevented).toBe(true);
    expect(chosen).toEqual([pdf]);
  });

  it('hands on a PDF chosen by clicking, also the same one twice in a row', () => {
    const emptied = vi.spyOn(input(), 'value', 'set');
    browse(pdf);
    browse(pdf);
    expect(chosen).toEqual([pdf, pdf]);
    // The browser reports the same file again only when the field was emptied.
    expect(emptied.mock.calls).toEqual([[''], ['']]);
  });

  it('does nothing when no file is chosen or something else is dropped', () => {
    browse();
    drag('drop', []);
    expect(chosen).toEqual([]);
    expect(document.body.textContent).not.toContain('PDF at a time');
  });

  it('refuses more than one file', async () => {
    drag('drop', [pdf, pdf]);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Upload one PDF at a time.'),
    );
    expect(chosen).toEqual([]);
  });

  it.each([
    ['notes.txt', 'text/plain'],
    ['fake.pdf', 'image/png'],
    ['a-folder', ''],
  ])('refuses %s with the type "%s"', async (name, type) => {
    drag('drop', [new File(['x'], name, { type })]);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Only PDF files can be uploaded.'),
    );
    expect(chosen).toEqual([]);
  });

  it('goes by the name when the browser does not know the type', () => {
    const untyped = new File(['%PDF-1.7'], 'INVOICE.PDF');
    drag('drop', [untyped]);
    expect(chosen).toEqual([untyped]);
  });

  it('shows where the file will land while it is dragged over', async () => {
    drag('dragover', [pdf]);
    await fixture.whenStable();
    expect(zone().classList).toContain('dragging');

    drag('dragleave', [pdf]);
    await fixture.whenStable();
    expect(zone().classList).not.toContain('dragging');
  });

  it('says "Uploading…" and takes no file while disabled', async () => {
    // There from the start and not part of the label, or a screen reader would not read it out loud.
    const status = page.querySelector('[role=status]')!;
    expect(status.textContent.trim()).toBe('');
    expect(status.closest('label')).toBeNull();

    fixture.componentRef.setInput('disabled', true);
    await fixture.whenStable();

    expect(status.textContent).toContain('Uploading…');
    expect(page.contains(status)).toBe(true);
    expect(zone().textContent).toContain('Uploading…');
    expect(input().getAttribute('aria-disabled')).toBe('true');
    const click = new MouseEvent('click', { cancelable: true });
    input().dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    // Still caught, or the browser would leave the app and open the file.
    expect(drag('drop', [pdf]).defaultPrevented).toBe(true);
    expect(chosen).toEqual([]);
  });
});
