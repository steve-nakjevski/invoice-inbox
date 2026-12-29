using System.Text;
using InvoiceInbox.Api.Auth;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using InvoiceInbox.Api.Settings;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Ingest;

/// <summary>What the workflow that reads invoices calls. It needs the shared key; a sign-in does not open it.</summary>
public static class IngestEndpoints
{
    private const int MaxAnswerBytes = 1024 * 1024;
    private const int DetailLength = 1000;
    private const string ReaderProblem = "The invoice reader reported a problem.";

    public static void MapIngestEndpoints(this IEndpointRouteBuilder routes)
    {
        var ingest = routes.MapGroup("/api/ingest");
        ingest.RequireAuthorization(policy =>
            policy.AddAuthenticationSchemes(ReaderKeyHandler.SchemeName).RequireAuthenticatedUser());
        ingest.MapPost("/email", EmailAsync)
            .WithMetadata(new RequestSizeLimitAttribute(InvoiceEndpoints.MaxRequestBytes));
        // The answer's own limit is counted while reading. This one only stops the server from reading an endless body.
        ingest.MapPost("/{id:guid}/answer", AnswerAsync)
            .WithMetadata(new RequestSizeLimitAttribute(InvoiceEndpoints.MaxRequestBytes));
        ingest.MapPost("/{id:guid}/failure", FailureAsync);
    }

    // The workflow already has the file, so it is not sent to the reader from here.
    private static async Task<IResult> EmailAsync(
        IFormFile? file, InvoiceService invoices, IOptions<StorageOptions> storage, IOptions<AiOptions> ai, CancellationToken ct)
    {
        var result = await invoices.CreateFromFormAsync(file, InvoiceSource.Email, ct);
        return result.Invoice is { } invoice
            ? TypedResults.Created($"/api/invoices/{invoice.Id}", new { invoiceId = invoice.Id, model = ai.Value.Model })
            : InvoiceEndpoints.Refusal(result.Outcome, storage.Value.MaxUploadMb);
    }

    private static async Task<IResult> AnswerAsync(
        Guid id,
        HttpRequest request,
        AppDbContext db,
        InvoiceService invoices,
        IOptions<IngestOptions> options,
        ILoggerFactory loggers,
        CancellationToken ct)
    {
        if (await ReadAtMostAsync(request.Body, MaxAnswerBytes, ct) is not { } body)
        {
            return TypedResults.Problem(title: "The answer is larger than 1 MB.", statusCode: StatusCodes.Status413PayloadTooLarge);
        }

        var invoice = await db.Invoices.Include(i => i.Lines).SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (invoice.Status != InvoiceStatus.Processing)
        {
            return NotWaiting();
        }

        // A reader of text, unlike a plain decoding, leaves out a byte order mark.
        using var text = new StreamReader(new MemoryStream(body), Encoding.UTF8);
        var answer = AiAnswerReader.Read(await text.ReadToEndAsync(ct));

        return await InvoiceEndpoints.UnlessChangedAsync(async () =>
        {
            await invoices.ApplyAnswerAsync(invoice, answer, ct);
            var logger = loggers.CreateLogger(typeof(IngestEndpoints));
            if (answer is AiReadResult.Failed(var reason))
            {
                // The reason is one of our own texts, never a part of the answer.
                logger.LogWarning("The reader's answer for invoice {InvoiceId} gave no fields: {Reason}", id, reason);
            }

            if (options.Value.CaptureFolder is { Length: > 0 } folder)
            {
                await CaptureAsync(folder, id, body, logger);
            }

            return TypedResults.NoContent();
        });
    }

    private static async Task<IResult> FailureAsync(
        Guid id, FailureReport report, AppDbContext db, InvoiceService invoices, ILoggerFactory loggers, CancellationToken ct)
    {
        var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id, ct);
        if (invoice is null)
        {
            return TypedResults.NotFound();
        }

        if (invoice.Status != InvoiceStatus.Processing)
        {
            return NotWaiting();
        }

        var reason = FieldRules.CleanText(report.Reason, 300) ?? ReaderProblem;
        return await InvoiceEndpoints.UnlessChangedAsync(async () =>
        {
            await invoices.ApplyAnswerAsync(invoice, new AiReadResult.Failed(reason), ct);
            if (report.Detail is { } detail)
            {
                loggers.CreateLogger(typeof(IngestEndpoints)).LogWarning(
                    "The invoice reader reported a problem with invoice {InvoiceId}: {Detail}", id, ForLog(detail));
            }

            return TypedResults.NoContent();
        });
    }

    private static IResult NotWaiting() => TypedResults.Problem(
        title: "This invoice is not waiting for an answer.", statusCode: StatusCodes.Status409Conflict);

    /// <returns>Null when the body is longer than the limit; the rest of it is then left unread.</returns>
    private static async Task<byte[]?> ReadAtMostAsync(Stream body, int limit, CancellationToken ct)
    {
        using var read = new MemoryStream();
        var buffer = new byte[81920];
        int count;
        while ((count = await body.ReadAsync(buffer, ct)) > 0)
        {
            if (read.Length + count > limit)
            {
                return null;
            }

            read.Write(buffer, 0, count);
        }

        return read.ToArray();
    }

    // Keeps the answer as it came, to build test cases from. The invoice is saved by now, so a failure here is only noted,
    // and a caller that goes away does not stop the writing.
    private static async Task CaptureAsync(string folder, Guid id, byte[] body, ILogger logger)
    {
        try
        {
            Directory.CreateDirectory(folder);
            await File.WriteAllBytesAsync(Path.Combine(folder, $"{id}.json"), body, CancellationToken.None);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            logger.LogWarning(error, "The answer for invoice {InvoiceId} could not be written to Ingest:CaptureFolder.", id);
        }
    }

    // Text from outside must not start new lines in the log or turn its reading direction around.
    private static string ForLog(string detail)
    {
        var text = new StringBuilder();
        foreach (var rune in detail.EnumerateRunes())
        {
            var shown = FieldRules.IsInvisible(rune) ? new Rune(' ') : rune;
            if (text.Length + shown.Utf16SequenceLength > DetailLength)
            {
                break;
            }

            text.Append(shown.ToString());
        }

        return text.ToString();
    }

    internal sealed record FailureReport(string? Reason, string? Detail);
}
