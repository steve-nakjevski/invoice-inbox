export interface SignedInUser {
  email: string;
}

export type SignInResult = 'ok' | 'wrong' | 'tooMany' | 'error';

export type InvoiceStatus = 'processing' | 'needsReview' | 'approved' | 'rejected' | 'failed';

export interface LineFields {
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
}

export interface InvoiceFields {
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  currency: string | null;
  lines: LineFields[];
  subtotal: number | null;
  tax: number | null;
  total: number | null;
}

/** How much a problem matters. Only a blocking one stops the approval. */
export type ProblemLevel = 'blocking' | 'warning' | 'note';

/** Two amounts that should be the same: what the others add up to, and what the invoice says. */
export interface ProblemSum {
  expected: number;
  stated: number;
  difference: number;
}

export interface Problem {
  code:
    | 'missingField'
    | 'totalsMismatch'
    | 'lineMismatch'
    | 'duplicateInvoice'
    | 'unknownSupplier'
    | 'taxIncluded';
  field: string | null;
  level: ProblemLevel;
  title: string;
  message: string;
  /** Only when two amounts do not match. */
  sum: ProblemSum | null;
}

const levels: readonly ProblemLevel[] = ['blocking', 'warning', 'note'];

/** The most serious level of the problems, or null when there are none. */
export function worstLevel(problems: readonly Problem[]): ProblemLevel | null {
  return levels.find((level) => problems.some((problem) => problem.level === level)) ?? null;
}

/** The most serious problem, or null when there is nothing more than a note. */
export function worstProblem(problems: readonly Problem[]): Problem | null {
  const level = worstLevel(problems);
  return level === 'note' ? null : (problems.find((problem) => problem.level === level) ?? null);
}

export interface InvoiceSummary {
  id: string;
  status: InvoiceStatus;
  source: 'upload' | 'email';
  originalFileName: string;
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  currency: string | null;
  total: number | null;
  createdAt: string;
  failureReason: string | null;
  canRetry: boolean;
  /** Empty unless the invoice waits for review. */
  problems: Problem[];
}

export interface InvoiceDetail extends InvoiceSummary, InvoiceFields {
  canApprove: boolean;
  needsDuplicateConfirmation: boolean;
  enteredByHand: boolean;
  /** Sent back with save, approve and reject, so that nobody decides on what they have not seen. */
  version: number;
}

/** What the list can show. "open" is everything that still needs somebody, or is being read. */
export type InvoiceView = 'open' | 'approved' | 'rejected';

/** All invoices waiting for review in short, whichever view was asked for. */
export interface Waiting {
  /** How many have a problem that is more than a note. */
  withProblems: number;
  /** Sorted by currency. */
  totals: { currency: string; total: number }[];
  /** The invoice to review first. */
  firstId: string | null;
}

export interface InvoiceList {
  items: InvoiceSummary[];
  counts: Record<InvoiceStatus, number>;
  waiting: Waiting;
}

/** Why a call to the invoice store did not work. The message can be shown as it is. */
export class StoreError extends Error {
  constructor(
    readonly kind:
      | 'notPdf'
      | 'tooLarge'
      | 'blocked'
      | 'needsConfirmation'
      | 'conflict'
      | 'invalid'
      | 'signedOut'
      | 'other',
    message: string,
    readonly problems?: Problem[],
    /** For "invalid": the first message of each field, named as in Problem.field. */
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}
