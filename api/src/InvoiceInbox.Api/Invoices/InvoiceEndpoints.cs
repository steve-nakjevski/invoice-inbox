using System.Globalization;
using InvoiceInbox.Api.Auth;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Settings;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Invoices;

public static class InvoiceEndpoints
{
    private const int ListLength = 200;

    // Stops the server from reading an endless body. The limit the user is told about is Storage:MaxUploadMb.
    public const long MaxRequestBytes = 16 * 1024 * 1024;

    public static void MapInvoiceEndpoints(this IEndpointRouteBuilder routes)
    {
        var invoices = routes.MapSignedInGroup("/api/invoices");
        invoices.MapGet("", ListAsync);
        invoices.MapPost("", UploadAsync).WithMetadata(new RequestSizeLimitAttribute(MaxRequestBytes));
        invoices.MapGet("/export.csv", ExportAsync);
        invoices.MapGet("/{id:guid}", DetailAsync);
        invoices.MapGet("/{id:guid}/file", FileAsync);
        invoices.MapPost("/{id:guid}/retry", RetryAsync);
        invoices.MapPost("/{id:guid}/enter-by-hand", EnterByHandAsync);
        invoices.MapPut("/{id:guid}", SaveAsync);
        invoices.MapPost("/{id:guid}/approve", ApproveAsync);
        invoices.MapPost("/{id:guid}/reject", RejectAsync);
    }

    /// <summary>The answer to a file that was not accepted.</summary>
    public static ProblemHttpResult Refusal(CreateOutcome outcome, int maxUploadMb) => outcome switch
    {
        CreateOutcome.NotAPdf => TypedResults.Problem(
            title: "Only PDF files can be uploaded.", statusCode: StatusCodes.Status400BadRequest),
        CreateOutcome.TooLarge => TypedResults.Problem(
            title: string.Create(CultureInfo.InvariantCulture, $"The file is larger than {maxUploadMb} MB."),
            statusCode: StatusCodes.Status413PayloadTooLarge),
        _ => throw new ArgumentOutOfRangeException(nameof(outcome), outcome, "The file was not refused."),
    };

    /// <summary>
    /// Runs a change that saves an invoice and returns its answer. When someone else saved the invoice after it was
    /// read, nothing is stored and the answer is 409.
    /// </summary>
    public static async Task<IResult> UnlessChangedAsync(Func<Task<IResult>> change)
    {
        try
        {
            return await change();
        }
        catch (DbUpdateConcurrencyException)
        {
            return ChangedMeanwhile();
        }
    }

    private static ProblemHttpResult ChangedMeanwhile() => Conflict("The invoice was changed in the meantime.");

    private static ProblemHttpResult Conflict(string title) =>
        TypedResults.Problem(title: title, statusCode: StatusCodes.Status409Conflict);

    private static async Task<IResult> ListAsync(string? status, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        var view = status?.ToLowerInvariant() ?? "open";
        InvoiceStatus[]? asked = view switch
        {
            // Those waiting for review come first and are read with their problems below.
            "open" => [InvoiceStatus.Failed, InvoiceStatus.Processing],
            "approved" => [InvoiceStatus.Approved],
            "rejected" => [InvoiceStatus.Rejected],
            _ => null,
        };
        if (asked is null)
        {
            return TypedResults.Problem(title: "There is no such invoice status.", statusCode: StatusCodes.Status400BadRequest);
        }

        var waiting = await invoices.WaitingAsync(ct);
        var others = await db.Invoices.AsNoTracking()
            .Where(i => asked.Contains(i.Status))
            .OrderByDescending(i => i.Status == InvoiceStatus.Failed)
            .ThenByDescending(i => i.CreatedAt)
            .ThenBy(i => i.Id)
            .Take(ListLength)
            .ToListAsync(ct);
        var counts = await db.Invoices
            .GroupBy(i => i.Status)
            .Select(group => new { Status = group.Key, Count = group.Count() })
            .ToDictionaryAsync(group => group.Status, group => group.Count, ct);

        var toReview = view == "open" ? waiting.Take(ListLength) : [];
        return TypedResults.Ok(new InvoiceListDto(
            [.. toReview, .. others.Select(invoice => invoices.ToSummary(invoice, []))],
            new StatusCountsDto(
                counts.GetValueOrDefault(InvoiceStatus.Processing),
                counts.GetValueOrDefault(InvoiceStatus.NeedsReview),
                counts.GetValueOrDefault(InvoiceStatus.Approved),
                counts.GetValueOrDefault(InvoiceStatus.Rejected),
                counts.GetValueOrDefault(InvoiceStatus.Failed)),
            Summarize(waiting)));
    }

    private static WaitingDto Summarize(IReadOnlyList<InvoiceSummaryDto> waiting) => new(
        waiting.Count(i => i.Problems.Any(p => p.Level != ProblemLevel.Note)),
        [.. waiting
            .Where(i => i is { Currency: not null, Total: not null })
            .GroupBy(i => i.Currency!, i => i.Total!.Value)
            .OrderBy(totals => totals.Key, StringComparer.Ordinal)
            .Select(totals => new CurrencyTotalDto(totals.Key, totals.Sum()))],
        waiting.Count > 0 ? waiting[0].Id : null);

    // The file is optional so that a request without one gets the same answer as a wrong file.
    private static async Task<IResult> UploadAsync(
        IFormFile? file, InvoiceService invoices, IOptions<StorageOptions> storage, CancellationToken ct)
    {
        var result = await invoices.CreateFromFormAsync(file, InvoiceSource.Upload, ct);
        if (result.Invoice is not { } invoice)
        {
            return Refusal(result.Outcome, storage.Value.MaxUploadMb);
        }

        await invoices.SendToReaderAsync(invoice, ct);
        return TypedResults.Created($"/api/invoices/{invoice.Id}", await invoices.ToSummaryAsync(invoice, ct));
    }

    private static async Task<IResult> ExportAsync(AppDbContext db, HttpResponse response, CancellationToken ct)
    {
        // The id keeps invoices approved at the same moment in the same order from one download to the next.
        var approved = await db.Invoices.AsNoTracking()
            .Where(i => i.Status == InvoiceStatus.Approved)
            .OrderBy(i => i.DecidedAt)
            .ThenBy(i => i.Id)
            .ToListAsync(ct);
        KeepOutOfCaches(response);
        return TypedResults.File(Csv.Export(approved), "text/csv; charset=utf-8", "approved-invoices.csv");
    }

    private static async Task<IResult> DetailAsync(Guid id, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        var invoice = await db.Invoices.Include(i => i.Lines).SingleOrDefaultAsync(i => i.Id == id, ct);
        return invoice is null ? TypedResults.NotFound() : TypedResults.Ok(await invoices.ToDetailAsync(invoice, ct));
    }

    private static async Task<IResult> RetryAsync(Guid id, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (!invoices.CanRetry(invoice))
        {
            return Conflict("This invoice cannot be sent again yet.");
        }

        return await UnlessChangedAsync(async () =>
        {
            await invoices.RetryAsync(invoice, ct);
            return TypedResults.Ok(await invoices.ToSummaryAsync(invoice, ct));
        });
    }

    private static async Task<IResult> EnterByHandAsync(Guid id, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        var invoice = await db.Invoices.Include(i => i.Lines).SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (invoice.Status != InvoiceStatus.Failed)
        {
            return Conflict("Only a failed invoice can be typed in by hand.");
        }

        return await UnlessChangedAsync(async () =>
        {
            await invoices.EnterByHandAsync(invoice, ct);
            return TypedResults.Ok(await invoices.ToDetailAsync(invoice, ct));
        });
    }

    private static async Task<IResult> SaveAsync(
        Guid id, InvoiceFieldsDto fields, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        // The annotations cannot say this about a date.
        var errors = new Dictionary<string, string[]>();
        CheckDate(errors, nameof(fields.InvoiceDate), fields.InvoiceDate);
        CheckDate(errors, nameof(fields.DueDate), fields.DueDate);
        if (errors.Count > 0)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var invoice = await db.Invoices.Include(i => i.Lines).SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (WhyNotChangeable(invoice, fields.Version) is { } refusal)
        {
            return refusal;
        }

        return await UnlessChangedAsync(async () =>
        {
            await invoices.SaveFieldsAsync(invoice, Clean(fields), ct);
            return TypedResults.Ok(await invoices.ToDetailAsync(invoice, ct));
        });
    }

    // Decided from what is stored. The request only says which version was seen and answers the question about a duplicate.
    private static async Task<IResult> ApproveAsync(
        Guid id, ApproveRequest request, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        var invoice = await db.Invoices.Include(i => i.Lines).SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (WhyNotChangeable(invoice, request.Version) is { } refusal)
        {
            return refusal;
        }

        var (problems, duplicateOfApproved) = await invoices.CheckAsync(invoice, ct);
        if (problems.Any(p => p.BlocksApproval))
        {
            return TypedResults.Problem(
                title: "Fix the highlighted problems first.",
                statusCode: StatusCodes.Status409Conflict,
                extensions: new Dictionary<string, object?> { ["problems"] = problems });
        }

        if (duplicateOfApproved && !request.ConfirmDuplicate)
        {
            return TypedResults.Problem(
                title: "An approved invoice from this supplier already has this number.",
                statusCode: StatusCodes.Status409Conflict,
                extensions: new Dictionary<string, object?> { ["code"] = "duplicateNeedsConfirmation" });
        }

        return await UnlessChangedAsync(async () =>
        {
            await invoices.DecideAsync(invoice, InvoiceStatus.Approved, ct);
            return TypedResults.Ok(await invoices.ToDetailAsync(invoice, ct));
        });
    }

    private static async Task<IResult> RejectAsync(
        Guid id, RejectRequest request, AppDbContext db, InvoiceService invoices, CancellationToken ct)
    {
        var invoice = await db.Invoices.Include(i => i.Lines).SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (WhyNotRejectable(invoice, request.Version) is { } refusal)
        {
            return refusal;
        }

        return await UnlessChangedAsync(async () =>
        {
            await invoices.DecideAsync(invoice, InvoiceStatus.Rejected, ct);
            return TypedResults.Ok(await invoices.ToDetailAsync(invoice, ct));
        });
    }

    /// <summary>
    /// The answer to a person who may not change or approve the invoice: it is not waiting for review, or it is no
    /// longer the version that person has seen. Null when nothing is in the way. Asked before anything is said about
    /// the values, and a change after it is noticed when the invoice is saved.
    /// </summary>
    private static ProblemHttpResult? WhyNotChangeable(Invoice invoice, uint? seenVersion) => invoice.Status switch
    {
        InvoiceStatus.NeedsReview => WhyNotSeen(invoice, seenVersion),
        InvoiceStatus.Processing => Conflict("This invoice is still being read."),
        InvoiceStatus.Failed => Conflict("This invoice could not be read. Send it again or type it in by hand first."),
        _ => Conflict("This invoice can no longer be changed."),
    };

    // A failed invoice has nothing to save or approve, but it can be rejected as it is.
    private static ProblemHttpResult? WhyNotRejectable(Invoice invoice, uint? seenVersion) =>
        invoice.Status == InvoiceStatus.Failed
            ? WhyNotSeen(invoice, seenVersion)
            : WhyNotChangeable(invoice, seenVersion);

    private static ProblemHttpResult? WhyNotSeen(Invoice invoice, uint? seenVersion) =>
        invoice.Version == seenVersion ? null : ChangedMeanwhile();

    private static void CheckDate(Dictionary<string, string[]> errors, string name, DateOnly? date)
    {
        if (date is { } value && !FieldRules.InRange(value))
        {
            errors[name] = [string.Create(
                CultureInfo.InvariantCulture,
                $"The date must be between {FieldRules.DateMin:yyyy-MM-dd} and {FieldRules.DateMax:yyyy-MM-dd}.")];
        }
    }

    // What is saved by hand is held to the same rules as what the reader finds.
    private static InvoiceFields Clean(InvoiceFieldsDto fields) => new(
        FieldRules.CleanText(fields.SupplierName, FieldRules.SupplierNameMax),
        FieldRules.CleanText(fields.InvoiceNumber, FieldRules.InvoiceNumberMax),
        fields.InvoiceDate,
        fields.DueDate,
        FieldRules.CleanCurrency(fields.Currency),
        [.. (fields.Lines ?? []).OfType<LineDto>().Select(line => new LineFields(
            FieldRules.CleanText(line.Description, FieldRules.DescriptionMax),
            FieldRules.CleanQuantity(line.Quantity),
            FieldRules.CleanUnitPrice(line.UnitPrice),
            FieldRules.CleanMoney(line.Amount)))],
        FieldRules.CleanMoney(fields.Subtotal),
        FieldRules.CleanMoney(fields.Tax),
        FieldRules.CleanMoney(fields.Total));

    // No download name, so the browser shows the PDF instead of saving it, and the sender's file name stays out of the headers.
    private static async Task<IResult> FileAsync(Guid id, AppDbContext db, IFileStore files, HttpResponse response, CancellationToken ct)
    {
        var storedName = await db.Invoices.Where(i => i.Id == id).Select(i => i.StoredFileName).SingleOrDefaultAsync(ct);
        if (storedName is null)
        {
            return TypedResults.NotFound();
        }

        KeepOutOfCaches(response);
        response.Headers.XContentTypeOptions = "nosniff";
        try
        {
            return TypedResults.File(files.OpenRead(storedName), "application/pdf", enableRangeProcessing: true);
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException)
        {
            return TypedResults.Problem(title: InvoiceService.PdfUnopenable, statusCode: StatusCodes.Status404NotFound);
        }
    }

    // Invoices are for the person who is signed in, and not to be kept by a browser or anything in between.
    private static void KeepOutOfCaches(HttpResponse response) => response.Headers.CacheControl = "private, no-store";
}
