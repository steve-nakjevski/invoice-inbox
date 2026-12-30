// Used only by the public demo, which has no server. Writes the same bytes as the export of the API.
import { StoredInvoice } from './demo-data';

const header =
  'Supplier,Invoice number,Invoice date,Due date,Currency,Subtotal,Tax,Total,Approved at';

/** The approved invoices, the first approved one first. */
export function approvedInvoicesCsv(invoices: StoredInvoice[]): Blob {
  const rows = invoices
    .filter((invoice) => invoice.status === 'approved')
    .sort((a, b) => compare(a.decidedAt ?? '', b.decidedAt ?? '') || compare(a.id, b.id))
    .map((invoice) =>
      [
        csvCell(invoice.supplierName),
        csvCell(invoice.invoiceNumber),
        invoice.invoiceDate ?? '',
        invoice.dueDate ?? '',
        csvCell(invoice.currency),
        money(invoice.subtotal),
        money(invoice.tax),
        money(invoice.total),
        // In UTC, to the minute.
        invoice.decidedAt?.slice(0, 16).replace('T', ' ') ?? '',
      ].join(','),
    );
  const text = [header, ...rows].map((row) => `${row}\r\n`).join('');
  // The mark at the start tells Excel that the file is UTF-8.
  return new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' });
}

/**
 * A text from an invoice as one cell. A spreadsheet would run a cell that starts like a formula, so it gets an
 * apostrophe in front. The same after a separator, because some programs also split at ";" or a tab.
 */
export function csvCell(value: string | null): string {
  const safe = (value ?? '').replace(
    /^(?=[\t\r])|(?<=(?:^|[;\t\r\n])[ "]*)(?=[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/g,
    "'",
  );
  return /[,"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function money(value: number | null): string {
  return value === null ? '' : value.toFixed(2);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
