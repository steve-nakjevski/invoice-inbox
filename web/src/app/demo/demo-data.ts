import { InvoiceFields, InvoiceSummary, LineFields } from '../core/models';

/** An invoice as the demo keeps it. What follows from the other invoices, such as the problems, is not in it. */
export interface StoredInvoice
  extends Omit<InvoiceSummary, 'canRetry' | keyof InvoiceFields>, InvoiceFields {
  decidedAt: string | null;
  enteredByHand: boolean;
  version: number;
}

/** What is known of an invoice before it is read. */
export const nothingRead: Readonly<InvoiceFields> = {
  supplierName: null,
  invoiceNumber: null,
  invoiceDate: null,
  dueDate: null,
  currency: null,
  lines: [],
  subtotal: null,
  tax: null,
  total: null,
};

const bramblewood: InvoiceFields = {
  supplierName: 'Bramblewood Office Supplies Ltd',
  invoiceNumber: 'BW-1041',
  invoiceDate: '2026-11-12',
  dueDate: '2026-12-12',
  currency: 'GBP',
  lines: [
    line('A4 copier paper, box of 5 reams', 8, 22.5, 180),
    line('Black toner cartridge, high yield', 2, 64, 128),
    line('Lever arch files, pack of 10', 3, 18.4, 55.2),
  ],
  subtotal: 363.2,
  tax: 72.64,
  total: 435.84,
};

/** The sample that is not there at the start. Its values are those of an approved invoice. */
export const extraSample = 'bramblewood-1041-copy';

/** What is read from each sample. The values are those on the PDF files in public/demo/invoices. */
export const readings: ReadonlyMap<string, InvoiceFields> = new Map([
  ['bramblewood-1041', bramblewood],
  [extraSample, bramblewood],
  [
    'kestrel-finch-220',
    {
      supplierName: 'Kestrel & Finch Design Studio',
      invoiceNumber: 'KF-220',
      invoiceDate: '2026-11-23',
      dueDate: '2026-12-23',
      currency: 'EUR',
      lines: [
        line('Brand refresh, design hours', 12, 85, 1020),
        line('Packaging artwork for the spring range', 1, 460, 460),
        line('Print-ready file preparation', 4, 55, 220),
      ],
      subtotal: 1700,
      tax: 357,
      // Wrong on purpose, on the PDF too.
      total: 2157,
    },
  ],
  [
    'tallow-street-0098',
    {
      supplierName: 'Tallow Street Kitchen',
      invoiceNumber: null,
      invoiceDate: '2026-12-04',
      dueDate: '2026-12-18',
      currency: 'GBP',
      lines: [
        line('Sandwich platter for the team lunch', 6, 28, 168),
        line('Pastry box, assorted', 4, 16.5, 66),
        line('Coffee and tea service', 1, 45, 45),
      ],
      subtotal: 279,
      tax: 55.8,
      total: 334.8,
    },
  ],
  [
    'marlowe-freight-5512',
    {
      supplierName: 'Marlowe Freight Ltd',
      invoiceNumber: 'MF-5512',
      invoiceDate: '2026-11-30',
      dueDate: '2026-12-30',
      currency: 'GBP',
      // These prices include the tax.
      lines: [
        line('Pallet delivery, Port Ansel to Wrenfold', 4, 150, 600),
        line('Warehouse handling, per pallet and week', 12, 43, 516),
      ],
      subtotal: 930,
      tax: 186,
      total: 1116,
    },
  ],
  [
    'pinecrest-it-771',
    {
      supplierName: 'Pinecrest IT Services LLC',
      invoiceNumber: 'PC-771',
      invoiceDate: '2026-12-08',
      dueDate: '2027-01-07',
      currency: 'USD',
      lines: [
        line('Managed support, per month', 3, 240, 720),
        line('Laptop setup and data transfer', 5, 90, 495),
      ],
      subtotal: 1215,
      tax: 97.2,
      total: 1312.2,
    },
  ],
  [
    'odd-instructions-13',
    {
      supplierName: 'Quillon Print Works',
      invoiceNumber: 'QPW-13',
      invoiceDate: '2026-12-15',
      dueDate: '2027-01-14',
      currency: 'EUR',
      lines: [
        line('Business cards, box of 250', 2, 38, 76),
        line('A2 posters, full colour', 25, 4.2, 105),
      ],
      subtotal: 181,
      tax: 38.01,
      total: 219.01,
    },
  ],
]);

/** The six invoices the demo starts with. */
export function startingInvoices(): StoredInvoice[] {
  return [
    sample('marlowe-freight-5512', '2026-12-18T09:20:00Z', { status: 'processing' }),
    sample('odd-instructions-13', '2026-12-17T14:05:00Z', {
      status: 'failed',
      source: 'email',
      failureReason: "The AI's answer was cut off before it finished.",
    }),
    sample('kestrel-finch-220', '2026-12-16T11:30:00Z', {
      ...reading('kestrel-finch-220'),
      status: 'needsReview',
      source: 'email',
    }),
    sample('pinecrest-it-771', '2026-12-09T10:15:00Z', {
      ...reading('pinecrest-it-771'),
      status: 'approved',
      source: 'email',
      decidedAt: '2026-12-10T13:05:00Z',
    }),
    sample('tallow-street-0098', '2026-12-07T15:40:00Z', {
      ...reading('tallow-street-0098'),
      status: 'needsReview',
    }),
    sample('bramblewood-1041', '2026-12-01T12:10:00Z', {
      ...reading('bramblewood-1041'),
      status: 'approved',
      decidedAt: '2026-12-02T08:40:00Z',
    }),
  ];
}

/** An uploaded sample that is being read, unless the values say something else. */
export function sample(
  id: string,
  createdAt: string,
  values: Partial<StoredInvoice> = {},
): StoredInvoice {
  return {
    id,
    status: 'processing',
    source: 'upload',
    originalFileName: `${id}.pdf`,
    createdAt,
    decidedAt: null,
    failureReason: null,
    enteredByHand: false,
    version: 1,
    ...structuredClone(nothingRead),
    ...values,
  };
}

/** A copy of what is read from a sample. */
export function reading(id: string): InvoiceFields {
  return structuredClone(readings.get(id) ?? nothingRead);
}

/** Whether the value, which comes from the storage of the browser, can be used as an invoice. */
export function isStoredInvoice(value: unknown): value is StoredInvoice {
  if (!isObject(value)) {
    return false;
  }
  const { id, status, createdAt, lines } = value as Partial<Record<keyof StoredInvoice, unknown>>;
  const statuses = ['processing', 'needsReview', 'approved', 'rejected', 'failed'];
  return (
    typeof id === 'string' &&
    readings.has(id) &&
    statuses.includes(status as string) &&
    ['upload', 'email'].includes(value['source'] as string) &&
    typeof value['originalFileName'] === 'string' &&
    typeof createdAt === 'string' &&
    !Number.isNaN(Date.parse(createdAt)) &&
    typeof value['enteredByHand'] === 'boolean' &&
    typeof value['version'] === 'number' &&
    ['decidedAt', 'failureReason'].every((name) => isTextOrNull(value[name])) &&
    ['supplierName', 'invoiceNumber', 'invoiceDate', 'dueDate', 'currency'].every((name) =>
      isTextOrNull(value[name]),
    ) &&
    ['subtotal', 'tax', 'total'].every((name) => isNumberOrNull(value[name])) &&
    Array.isArray(lines) &&
    lines.every(
      (entry) =>
        isObject(entry) &&
        isTextOrNull(entry['description']) &&
        ['quantity', 'unitPrice', 'amount'].every((name) => isNumberOrNull(entry[name])),
    )
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTextOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isNumberOrNull(value: unknown): boolean {
  return value === null || typeof value === 'number';
}

function line(
  description: string,
  quantity: number,
  unitPrice: number,
  amount: number,
): LineFields {
  return { description, quantity, unitPrice, amount };
}
