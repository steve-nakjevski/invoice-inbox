using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Ingest;
using InvoiceInbox.Api.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Invoices;

/// <summary>Cleans the texts that come with an invoice.</summary>
public static class Keys
{
    private const int FileNameLength = 200;

    /// <summary>The form in which supplier names and invoice numbers are compared. Null when nothing is left.</summary>
    public static string? Normalize(string? value) => FieldRules.Tidy(value)?.ToUpperInvariant();

    /// <summary>The name of an uploaded file as it is stored and shown. It may still look like a path: it is only text.</summary>
    public static string CleanFileName(string? fileName)
    {
        var visible = string.Concat((fileName ?? "").EnumerateRunes().Where(rune => !FieldRules.IsInvisible(rune))).Trim();
        var length = 0;
        foreach (var rune in visible.EnumerateRunes())
        {
            // A character of two parts is kept whole or left out.
            if (length + rune.Utf16SequenceLength > FileNameLength)
            {
                break;
            }

            length += rune.Utf16SequenceLength;
        }

        var name = visible[..length].TrimEnd();
        return name.Length == 0 ? "invoice.pdf" : name;
    }
}

public enum CreateOutcome { Created, NotAPdf, TooLarge }

/// <summary>Invoice is set only when the outcome is Created.</summary>
public sealed record CreateResult(CreateOutcome Outcome, Invoice? Invoice = null);

public sealed class InvoiceService(
    AppDbContext db,
    IFileStore files,
    IInvoiceReader reader,
    IOptions<StorageOptions> storage,
    IOptions<IngestOptions> ingest,
    TimeProvider timeProvider,
    ILogger<InvoiceService> logger)
{
    private const string ReaderUnreachable = "Could not reach the invoice reader.";
    public const string PdfUnopenable = "The stored PDF could not be opened.";

    /// <summary>Stores the file and a new invoice for it, still to be sent to the reader.</summary>
    /// <param name="pdf">A stream that can seek, such as that of an uploaded file.</param>
    public async Task<CreateResult> CreateAsync(Stream pdf, string fileName, InvoiceSource source, CancellationToken ct)
    {
        if (pdf.Length > storage.Value.MaxUploadMb * 1024L * 1024L)
        {
            return new CreateResult(CreateOutcome.TooLarge);
        }

        var firstBytes = new byte[PdfSniffer.SearchLength];
        var count = await pdf.ReadAtLeastAsync(firstBytes, firstBytes.Length, throwOnEndOfStream: false, ct);
        if (!PdfSniffer.LooksLikePdf(firstBytes.AsSpan(0, count)))
        {
            return new CreateResult(CreateOutcome.NotAPdf);
        }

        pdf.Position = 0;
        var now = timeProvider.GetUtcNow().UtcDateTime;
        var invoice = new Invoice
        {
            Status = InvoiceStatus.Processing,
            Source = source,
            OriginalFileName = Keys.CleanFileName(fileName),
            StoredFileName = await files.SaveAsync(pdf, ct),
            FileSizeBytes = pdf.Length,
            CreatedAt = now,
            ProcessingStartedAt = now,
            UpdatedAt = now,
        };

        try
        {
            db.Invoices.Add(invoice);
            // The file is written, so a caller that goes away no longer stops the invoice from being kept.
            await db.SaveChangesAsync(CancellationToken.None);
        }
        catch
        {
            files.Delete(invoice.StoredFileName);
            throw;
        }

        return new CreateResult(CreateOutcome.Created, invoice);
    }

    /// <summary>Does the same for a file posted in a form. A form without the file is answered like a wrong file.</summary>
    public async Task<CreateResult> CreateFromFormAsync(IFormFile? file, InvoiceSource source, CancellationToken ct)
    {
        if (file is null)
        {
            return new CreateResult(CreateOutcome.NotAPdf);
        }

        await using var pdf = file.OpenReadStream();
        return await CreateAsync(pdf, file.FileName, source, ct);
    }

    /// <summary>Stores what the reader made of the file: the fields to review, or why there are none.</summary>
    /// <param name="invoice">An invoice waiting for its answer, loaded together with its lines.</param>
    public async Task ApplyAnswerAsync(Invoice invoice, AiReadResult answer, CancellationToken ct)
    {
        switch (answer)
        {
            case AiReadResult.Read(var fields):
                SetFields(invoice, fields);
                invoice.Status = InvoiceStatus.NeedsReview;
                invoice.FailureReason = null;
                break;
            case AiReadResult.Failed(var reason):
                invoice.Status = InvoiceStatus.Failed;
                invoice.FailureReason = reason;
                break;
        }

        invoice.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Stores the fields a person corrected in place of the ones the invoice had.</summary>
    /// <param name="invoice">An invoice waiting for review, loaded together with its lines.</param>
    public async Task SaveFieldsAsync(Invoice invoice, InvoiceFields fields, CancellationToken ct)
    {
        SetFields(invoice, fields);
        invoice.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Approves or rejects an invoice. Whether it may be is for the caller to find out first.</summary>
    public async Task DecideAsync(Invoice invoice, InvoiceStatus decision, CancellationToken ct)
    {
        var now = timeProvider.GetUtcNow().UtcDateTime;
        invoice.Status = decision;
        invoice.FailureReason = null;
        invoice.DecidedAt = now;
        invoice.UpdatedAt = now;
        await db.SaveChangesAsync(ct);
    }

    // The lines are replaced as a whole. The old ones are deleted in the same save.
    private static void SetFields(Invoice invoice, InvoiceFields fields)
    {
        invoice.SupplierName = fields.SupplierName;
        invoice.SupplierKey = Keys.Normalize(fields.SupplierName);
        invoice.InvoiceNumber = fields.InvoiceNumber;
        invoice.InvoiceNumberKey = Keys.Normalize(fields.InvoiceNumber);
        invoice.InvoiceDate = fields.InvoiceDate;
        invoice.DueDate = fields.DueDate;
        invoice.Currency = fields.Currency;
        invoice.Subtotal = fields.Subtotal;
        invoice.Tax = fields.Tax;
        invoice.Total = fields.Total;
        invoice.Lines.Clear();
        invoice.Lines.AddRange(fields.Lines.Select((line, position) => new InvoiceLine
        {
            Position = position,
            Description = line.Description,
            Quantity = line.Quantity,
            UnitPrice = line.UnitPrice,
            Amount = line.Amount,
        }));
    }

    /// <summary>
    /// Sends the stored file to the reader and marks the invoice as failed when that is not possible, whatever goes
    /// wrong. Only the caller's own cancellation is passed on, after the invoice is saved. Afterwards the invoice is as
    /// it is stored: the answer may already have arrived, or someone else may have changed it in the meantime.
    /// </summary>
    public async Task SendToReaderAsync(Invoice invoice, CancellationToken ct)
    {
        // Why the invoice failed, if it does: it depends on how far the hand-over got.
        string? reason = PdfUnopenable;
        try
        {
            await using var pdf = files.OpenRead(invoice.StoredFileName);
            reason = ReaderUnreachable;
            if (await reader.SendAsync(invoice.Id, invoice.OriginalFileName, pdf, ct))
            {
                reason = null;
            }
        }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            // Only the kind of error: its message could hold a path, the address or the key.
            logger.LogWarning(
                "Invoice {InvoiceId} could not be handed to the reader: {Reason}.", invoice.Id, error.GetType().Name);
        }
        catch (Exception)
        {
            await MarkFailedAsync(invoice, ReaderUnreachable);
            throw;
        }

        if (reason is not null)
        {
            await MarkFailedAsync(invoice, reason);
            return;
        }

        // Outside the try and not cancellable: the reader has the file, so this can no longer make the invoice fail.
        await db.Entry(invoice).ReloadAsync(CancellationToken.None);
    }

    // Not cancellable: an invoice left as processing would look as if the reader had it.
    private async Task MarkFailedAsync(Invoice invoice, string reason)
    {
        invoice.Status = InvoiceStatus.Failed;
        invoice.FailureReason = reason;
        invoice.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        try
        {
            await db.SaveChangesAsync(CancellationToken.None);
        }
        catch (DbUpdateConcurrencyException)
        {
            await db.Entry(invoice).ReloadAsync(CancellationToken.None);
        }
    }

    /// <summary>Sends the file of a failed or stuck invoice to the reader again.</summary>
    /// <param name="invoice">An invoice that <see cref="CanRetry"/> allows.</param>
    public async Task RetryAsync(Invoice invoice, CancellationToken ct)
    {
        var now = timeProvider.GetUtcNow().UtcDateTime;
        invoice.Status = InvoiceStatus.Processing;
        invoice.FailureReason = null;
        invoice.ProcessingStartedAt = now;
        invoice.UpdatedAt = now;
        // Saved before sending, so that of two retries at the same moment only one sends.
        await db.SaveChangesAsync(CancellationToken.None);
        await SendToReaderAsync(invoice, ct);
    }

    /// <summary>Opens a failed invoice for review with empty fields, to be filled in from the PDF.</summary>
    public async Task EnterByHandAsync(Invoice invoice, CancellationToken ct)
    {
        invoice.Status = InvoiceStatus.NeedsReview;
        invoice.FailureReason = null;
        invoice.EnteredByHand = true;
        invoice.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Looks at the other invoices from the same supplier.</summary>
    public async Task<CheckContext> ContextForAsync(Invoice invoice, CancellationToken ct) =>
        (await ContextsForAsync([invoice], ct))[invoice.Id];

    /// <summary>Does the same for many invoices, with one query for all of them.</summary>
    /// <returns>What there is to know about each invoice, by its id.</returns>
    public async Task<IReadOnlyDictionary<Guid, CheckContext>> ContextsForAsync(
        IReadOnlyCollection<Invoice> invoices, CancellationToken ct)
    {
        var suppliers = invoices.Select(i => i.SupplierKey).OfType<string>().Distinct().ToArray();
        // Rejected and failed invoices never count.
        var candidates = await db.Invoices
            .Where(i => i.SupplierKey != null && suppliers.Contains(i.SupplierKey))
            .Where(i => i.Status == InvoiceStatus.Approved
                || i.Status == InvoiceStatus.Processing
                || i.Status == InvoiceStatus.NeedsReview)
            .Select(i => new { i.Id, i.SupplierKey, i.InvoiceNumberKey, Approved = i.Status == InvoiceStatus.Approved })
            .ToListAsync(ct);
        var approvedOfSupplier = candidates.Where(i => i.Approved).ToLookup(i => i.SupplierKey);
        var withNumber = candidates.ToLookup(i => (i.SupplierKey, i.InvoiceNumberKey));

        return invoices.ToDictionary(invoice => invoice.Id, invoice =>
        {
            if (invoice.SupplierKey is not { } supplier)
            {
                return new CheckContext(SupplierKnown: false, DuplicateExists: false, DuplicateOfApproved: false);
            }

            var supplierKnown = approvedOfSupplier[supplier].Any(i => i.Id != invoice.Id);
            if (invoice.InvoiceNumberKey is not { } number)
            {
                return new CheckContext(supplierKnown, DuplicateExists: false, DuplicateOfApproved: false);
            }

            var duplicates = withNumber[(supplier, number)].Where(i => i.Id != invoice.Id).ToList();
            return new CheckContext(supplierKnown, duplicates.Count > 0, duplicates.Any(i => i.Approved));
        });
    }

    /// <summary>All invoices waiting for review with their problems: blocked ones first, then those with a warning.</summary>
    public async Task<IReadOnlyList<InvoiceSummaryDto>> WaitingAsync(CancellationToken ct)
    {
        var waiting = await db.Invoices.AsNoTracking()
            .Include(i => i.Lines)
            .Where(i => i.Status == InvoiceStatus.NeedsReview)
            .OrderByDescending(i => i.CreatedAt)
            .ThenBy(i => i.Id)
            .ToListAsync(ct);
        var contexts = await ContextsForAsync(waiting, ct);
        // The sort keeps the order of the query among invoices of the same level.
        return [.. waiting
            .Select(invoice => ToSummary(invoice, Check(invoice, contexts[invoice.Id])))
            .OrderBy(invoice => invoice.Problems.Select(p => p.Level).Append(ProblemLevel.Note).Min())];
    }

    /// <summary>The invoice as the list shows it.</summary>
    /// <param name="invoice">An invoice that this service's database context keeps track of.</param>
    public async Task<InvoiceSummaryDto> ToSummaryAsync(Invoice invoice, CancellationToken ct)
    {
        if (invoice.Status != InvoiceStatus.NeedsReview)
        {
            return ToSummary(invoice, []);
        }

        await db.Entry(invoice).Collection(i => i.Lines).LoadAsync(ct);
        return ToSummary(invoice, (await CheckAsync(invoice, ct)).Problems);
    }

    /// <param name="problems">The problems found in an invoice waiting for review. Any other invoice has none.</param>
    public InvoiceSummaryDto ToSummary(Invoice invoice, IReadOnlyList<Problem> problems) => new(
        invoice.Id,
        invoice.Status,
        invoice.Source,
        invoice.OriginalFileName,
        invoice.SupplierName,
        invoice.InvoiceNumber,
        invoice.InvoiceDate,
        invoice.Currency,
        invoice.Total,
        invoice.CreatedAt,
        invoice.FailureReason,
        CanRetry(invoice),
        problems);

    /// <param name="invoice">An invoice loaded together with its lines.</param>
    public async Task<InvoiceDetailDto> ToDetailAsync(Invoice invoice, CancellationToken ct)
    {
        var lines = invoice.Lines.OrderBy(l => l.Position).ToList();

        // Only an invoice waiting for review has anything to check.
        var toReview = invoice.Status == InvoiceStatus.NeedsReview;
        IReadOnlyList<Problem> problems = [];
        var needsDuplicateConfirmation = false;
        if (toReview)
        {
            (problems, needsDuplicateConfirmation) = await CheckAsync(invoice, ct);
        }

        var summary = ToSummary(invoice, problems);
        return new InvoiceDetailDto(
            summary.Id,
            summary.Status,
            summary.Source,
            summary.OriginalFileName,
            summary.SupplierName,
            summary.InvoiceNumber,
            summary.InvoiceDate,
            summary.Currency,
            summary.Total,
            summary.CreatedAt,
            summary.FailureReason,
            summary.CanRetry,
            invoice.DueDate,
            invoice.Subtotal,
            invoice.Tax,
            [.. lines.Select(l => new LineDto(l.Description, l.Quantity, l.UnitPrice, l.Amount))],
            problems,
            CanApprove: toReview && !problems.Any(p => p.BlocksApproval),
            needsDuplicateConfirmation,
            invoice.EnteredByHand,
            invoice.Version);
    }

    /// <summary>Checks the stored fields against the other invoices as they are now.</summary>
    /// <param name="invoice">An invoice loaded together with its lines.</param>
    public async Task<(IReadOnlyList<Problem> Problems, bool DuplicateOfApproved)> CheckAsync(
        Invoice invoice, CancellationToken ct)
    {
        var context = await ContextForAsync(invoice, ct);
        return (Check(invoice, context), context.DuplicateOfApproved);
    }

    private static IReadOnlyList<Problem> Check(Invoice invoice, CheckContext context) => InvoiceChecker.Check(
        new InvoiceFields(
            invoice.SupplierName,
            invoice.InvoiceNumber,
            invoice.InvoiceDate,
            invoice.DueDate,
            invoice.Currency,
            [.. invoice.Lines.OrderBy(l => l.Position)
                .Select(l => new LineFields(l.Description, l.Quantity, l.UnitPrice, l.Amount))],
            invoice.Subtotal,
            invoice.Tax,
            invoice.Total),
        context);

    public bool CanRetry(Invoice invoice) =>
        invoice.Status == InvoiceStatus.Failed
        || (invoice.Status == InvoiceStatus.Processing
            && timeProvider.GetUtcNow().UtcDateTime - invoice.ProcessingStartedAt > TimeSpan.FromMinutes(ingest.Value.StaleAfterMinutes));
}
