using System.Net;
using System.Net.Http.Json;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace InvoiceInbox.Api.Tests;

public class RetryTests(ApiFactory factory)
{
    private const string Unreachable = "Could not reach the invoice reader.";
    private const string Unopenable = "The stored PDF could not be opened.";
    private const string CannotRetry = "This invoice cannot be sent again yet.";
    private const string OnlyFailed = "Only a failed invoice can be typed in by hand.";

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Retry_AFailedInvoice_SendsThePdfAgain_AndSetsProcessing_AndClearsTheReason()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await RetryAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(id, invoice.Id);
        Assert.Equal(InvoiceStatus.Processing, invoice.Status);
        Assert.Null(invoice.FailureReason);
        Assert.False(invoice.CanRetry);

        var sent = Assert.Single(factory.Reader.Sent);
        Assert.Equal(id, sent.Id);
        Assert.Equal(ApiFactory.TinyPdf(), sent.Bytes);

        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Processing, stored.Status);
        Assert.Null(stored.FailureReason);
        Assert.Equal(stored.UpdatedAt, stored.ProcessingStartedAt);
        Assert.True(stored.ProcessingStartedAt - stored.CreatedAt >= TimeSpan.FromMinutes(1));

        using var again = await RetryAsync(client, id);
        await AssertProblemAsync(again, HttpStatusCode.Conflict, CannotRetry);
        Assert.Single(factory.Reader.Sent);
    }

    [Fact]
    public async Task Retry_WhenTheAnswerArrivesWhileSending_AnswersTheCurrentState()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        factory.Reader.WhileSending = factory.AnswerAsync;

        using var response = await RetryAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(InvoiceStatus.NeedsReview, invoice.Status);
        Assert.Equal("Blue Harbor Supplies", invoice.SupplierName);
        Assert.Equal("unknownSupplier", Assert.Single(invoice.Problems).Code);
    }

    [Fact]
    public async Task Retry_WhenTheReaderIsStillUnreachable_StaysFailed()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        factory.Reader.Reachable = false;

        using var response = await RetryAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(InvoiceStatus.Failed, invoice.Status);
        Assert.Equal(Unreachable, invoice.FailureReason);
        Assert.True(invoice.CanRetry);
        Assert.Equal(Unreachable, (await factory.StoredAsync(id)).FailureReason);
    }

    [Fact]
    public async Task Retry_ProcessingYoungerThanFiveMinutes_Returns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewProcessingAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(4));

        using var response = await RetryAsync(client, id);

        await AssertProblemAsync(response, HttpStatusCode.Conflict, CannotRetry);
        Assert.Empty(factory.Reader.Sent);
    }

    [Fact]
    public async Task Retry_ProcessingOlderThanFiveMinutes_SendsAgain()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewProcessingAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(6));
        var list = await client.GetFromJsonAsync<InvoiceListDto>(
            "/api/invoices?status=open", ApiFactory.Json, Cancellation);
        Assert.True(Assert.Single(list!.Items).CanRetry);

        using var response = await RetryAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(InvoiceStatus.Processing, invoice.Status);
        Assert.False(invoice.CanRetry);
        Assert.Equal(id, Assert.Single(factory.Reader.Sent).Id);
    }

    [Fact]
    public async Task Retry_AnApprovedInvoice_Returns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Invoices
                .Where(i => i.Id == id)
                .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, InvoiceStatus.Approved), Cancellation);
        }

        using var response = await RetryAsync(client, id);

        await AssertProblemAsync(response, HttpStatusCode.Conflict, CannotRetry);
        Assert.Equal(InvoiceStatus.Approved, (await factory.StoredAsync(id)).Status);
        Assert.Empty(factory.Reader.Sent);
    }

    [Fact]
    public async Task Retry_AnEmailInvoice_SendsTheStoredPdfToTheReader()
    {
        using var client = await SignedInAfterResetAsync();
        using var reader = factory.ReaderClient();
        using var form = new MultipartFormDataContent { { new ByteArrayContent(ApiFactory.TinyPdf()), "file", "mail.pdf" } };
        using var created = await reader.PostAsync("/api/ingest/email", form, Cancellation);
        var id = (await ReadAsync<Created>(created)).InvoiceId;
        using var failure = await reader.PostAsJsonAsync($"/api/ingest/{id}/failure", new { reason = "Busy." }, Cancellation);
        Assert.Equal(HttpStatusCode.NoContent, failure.StatusCode);
        Assert.Empty(factory.Reader.Sent);

        using var response = await RetryAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(ApiFactory.TinyPdf(), Assert.Single(factory.Reader.Sent).Bytes);
    }

    [Fact]
    public async Task Retry_TwiceAtTheSameMoment_SendsThePdfOnce()
    {
        await factory.ResetAsync();
        var id = await NewFailedAsync();
        // Holds each save until both requests have read the invoice and want to write it.
        var bothSaving = new SaveTogether(2);
        await using var host = WithInterceptor(bothSaving);
        using var client = await ApiFactory.SignedInClientAsync(host);

        var responses = await Task.WhenAll(RetryAsync(client, id), RetryAsync(client, id));

        var lost = Assert.Single(responses, r => r.StatusCode != HttpStatusCode.OK);
        await AssertProblemAsync(lost, HttpStatusCode.Conflict, "The invoice was changed in the meantime.");
        Assert.Single(factory.Reader.Sent);
        Array.ForEach(responses, r => r.Dispose());
    }

    [Fact]
    public async Task EnterByHand_AFailedInvoice_GivesNeedsReview_WithMissingFieldProblems_AndKeepsThePdf()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        var before = await factory.StoredAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await EnterByHandAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceDetailDto>(response);
        Assert.Equal(InvoiceStatus.NeedsReview, invoice.Status);
        Assert.True(invoice.EnteredByHand);
        Assert.Null(invoice.FailureReason);
        Assert.False(invoice.CanRetry);
        Assert.False(invoice.CanApprove);
        Assert.Null(invoice.SupplierName);
        Assert.Null(invoice.InvoiceNumber);
        Assert.Null(invoice.InvoiceDate);
        Assert.Null(invoice.Currency);
        Assert.Null(invoice.Total);
        Assert.Empty(invoice.Lines);
        Assert.All(invoice.Problems, problem => Assert.Equal("missingField", problem.Code));
        Assert.Equal(
            ["supplierName", "invoiceNumber", "invoiceDate", "currency", "total", "lines"],
            invoice.Problems.Select(problem => problem.Field));

        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.True(stored.EnteredByHand);
        Assert.Null(stored.FailureReason);
        Assert.True(stored.UpdatedAt > before.UpdatedAt);
        Assert.Equal(ApiFactory.TinyPdf(), await client.GetByteArrayAsync($"/api/invoices/{id}/file", Cancellation));
        Assert.Empty(factory.Reader.Sent);
    }

    [Fact]
    public async Task EnterByHand_AProcessingInvoice_Returns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewProcessingAsync();

        using var response = await EnterByHandAsync(client, id);

        await AssertProblemAsync(response, HttpStatusCode.Conflict, OnlyFailed);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Processing, stored.Status);
        Assert.False(stored.EnteredByHand);
    }

    [Fact]
    public async Task EnterByHand_AnInvoiceInReview_Returns409_AndKeepsItsFields()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await EnterByHandAsync(client, id);

        await AssertProblemAsync(response, HttpStatusCode.Conflict, OnlyFailed);
        var stored = await factory.StoredAsync(id);
        Assert.Equal("Blue Harbor Supplies", stored.SupplierName);
        Assert.Equal(2, stored.Lines.Count);
        Assert.False(stored.EnteredByHand);
    }

    [Fact]
    public async Task Answer_AfterEnterByHand_Returns409_AndKeepsTheInvoice()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        using var entered = await EnterByHandAsync(client, id);
        Assert.Equal(HttpStatusCode.OK, entered.StatusCode);
        using var reader = factory.ReaderClient();

        using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        await AssertProblemAsync(response, HttpStatusCode.Conflict, "This invoice is not waiting for an answer.");
        var stored = await factory.StoredAsync(id);
        Assert.Null(stored.SupplierName);
        Assert.Empty(stored.Lines);
        Assert.True(stored.EnteredByHand);
    }

    [Theory]
    [InlineData("retry")]
    [InlineData("enter-by-hand")]
    public async Task RetryAndEnterByHand_OfAnUnknownInvoice_Return404(string action)
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await client.PostAsync($"/api/invoices/{Guid.NewGuid()}/{action}", null, Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Upload_WhenTheCallerLeavesRightAfterTheHandOver_LeavesTheInvoiceWithTheReader()
    {
        await factory.ResetAsync();
        using var caller = new CancellationTokenSource();
        factory.Reader.WhileSending = _ => caller.CancelAsync();
        await using var scope = factory.Services.CreateAsyncScope();
        var service = scope.ServiceProvider.GetRequiredService<InvoiceService>();
        var invoice = (await service.CreateAsync(
            new MemoryStream(ApiFactory.TinyPdf()), "invoice.pdf", InvoiceSource.Upload, caller.Token)).Invoice!;

        await service.SendToReaderAsync(invoice, caller.Token);

        var stored = await factory.StoredAsync(invoice.Id);
        Assert.Equal(InvoiceStatus.Processing, stored.Status);
        Assert.Null(stored.FailureReason);
    }

    [Fact]
    public async Task Upload_WhenTheCallerLeavesDuringTheHandOver_LeavesTheInvoiceFailed_NotProcessing()
    {
        await factory.ResetAsync();
        using var caller = new CancellationTokenSource();
        factory.Reader.WhileSending = async _ =>
        {
            await caller.CancelAsync();
            caller.Token.ThrowIfCancellationRequested();
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var service = scope.ServiceProvider.GetRequiredService<InvoiceService>();
        var invoice = (await service.CreateAsync(
            new MemoryStream(ApiFactory.TinyPdf()), "invoice.pdf", InvoiceSource.Upload, caller.Token)).Invoice!;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.SendToReaderAsync(invoice, caller.Token));

        var stored = await factory.StoredAsync(invoice.Id);
        Assert.Equal(InvoiceStatus.Failed, stored.Status);
        Assert.Equal(Unreachable, stored.FailureReason);
    }

    [Fact]
    public async Task Upload_WhenTheCallerLeavesWhileTheInvoiceIsSaved_StillStoresIt()
    {
        await factory.ResetAsync();
        using var caller = new CancellationTokenSource();
        await using var host = WithInterceptor(new CancelWhileSaving(caller));
        await using var scope = host.Services.CreateAsyncScope();

        var result = await scope.ServiceProvider.GetRequiredService<InvoiceService>().CreateAsync(
            new MemoryStream(ApiFactory.TinyPdf()), "invoice.pdf", InvoiceSource.Upload, caller.Token);

        Assert.True(caller.IsCancellationRequested);
        Assert.Equal(InvoiceStatus.Processing, (await factory.StoredAsync(result.Invoice!.Id)).Status);
        Assert.Single(Directory.GetFiles(factory.StorageFolder));
    }

    [Fact]
    public async Task Retry_WhenTheStoredPdfIsMissing_LeavesTheInvoiceFailed_AndItCanBeTypedIn()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        File.Delete(Assert.Single(Directory.GetFiles(factory.StorageFolder)));

        using var response = await RetryAsync(client, id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(InvoiceStatus.Failed, invoice.Status);
        Assert.Equal(Unopenable, invoice.FailureReason);
        Assert.True(invoice.CanRetry);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Failed, stored.Status);
        Assert.Equal(Unopenable, stored.FailureReason);
        Assert.Empty(factory.Reader.Sent);

        using var entered = await EnterByHandAsync(client, id);
        Assert.Equal(HttpStatusCode.OK, entered.StatusCode);
        Assert.Equal(InvoiceStatus.NeedsReview, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Upload_WhenTheStoredPdfCannotBeOpened_LeavesTheInvoiceFailed_NotProcessing()
    {
        await factory.ResetAsync();
        var log = new ListLogger();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<ILoggerProvider>(log);
            services.AddSingleton<IFileStore>(new UnopenableFiles(factory.Services.GetRequiredService<IFileStore>()));
        }));
        using var client = await ApiFactory.SignedInClientAsync(host);

        using var response = await UploadAsync(client);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(InvoiceStatus.Failed, invoice.Status);
        Assert.Equal(Unopenable, invoice.FailureReason);
        Assert.Equal(Unopenable, (await factory.StoredAsync(invoice.Id)).FailureReason);
        Assert.Empty(factory.Reader.Sent);
        Assert.Equal(invoice.Id, Assert.Single(log.ValuesNamed("InvoiceId")));
        Assert.Equal(nameof(UnauthorizedAccessException), Assert.Single(log.ValuesNamed("Reason")));
    }

    [Fact]
    public async Task Upload_WhenTheReaderThrows_LeavesTheInvoiceFailed_AndLogsOnlyTheKindOfError()
    {
        await factory.ResetAsync();
        factory.Reader.WhileSending = _ => throw new InvalidOperationException("Something secret.");
        var log = new ListLogger();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(
            services => services.AddSingleton<ILoggerProvider>(log)));
        using var client = await ApiFactory.SignedInClientAsync(host);

        using var response = await UploadAsync(client);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var invoice = await ReadAsync<InvoiceSummaryDto>(response);
        Assert.Equal(InvoiceStatus.Failed, invoice.Status);
        Assert.Equal(Unreachable, invoice.FailureReason);
        Assert.Equal(Unreachable, (await factory.StoredAsync(invoice.Id)).FailureReason);
        Assert.Equal(invoice.Id, Assert.Single(log.ValuesNamed("InvoiceId")));
        Assert.Equal(nameof(InvalidOperationException), Assert.Single(log.ValuesNamed("Reason")));
        Assert.All(log.Entries, entry => Assert.Null(entry.Exception));
        Assert.DoesNotContain(log.Entries, entry => entry.Text.Contains("Something secret.", StringComparison.Ordinal));
    }

    private Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> WithInterceptor(IInterceptor interceptor) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(
            services => services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(interceptor))));

    private async Task<HttpClient> SignedInAfterResetAsync()
    {
        await factory.ResetAsync();
        return await factory.SignedInClientAsync();
    }

    /// <summary>An invoice whose hand-over did not work, with nothing left in the reader's list.</summary>
    private async Task<Guid> NewFailedAsync()
    {
        var id = await factory.NewProcessingAsync();
        using var reader = factory.ReaderClient();
        using var response = await reader.PostAsJsonAsync($"/api/ingest/{id}/failure", new { reason = "Busy." }, Cancellation);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        return id;
    }

    private static async Task<HttpResponseMessage> UploadAsync(HttpClient client)
    {
        using var form = new MultipartFormDataContent { { new ByteArrayContent(ApiFactory.TinyPdf()), "file", "invoice.pdf" } };
        return await client.PostAsync("/api/invoices", form, Cancellation);
    }

    private static Task<HttpResponseMessage> RetryAsync(HttpClient client, Guid id) =>
        client.PostAsync($"/api/invoices/{id}/retry", null, Cancellation);

    private static Task<HttpResponseMessage> EnterByHandAsync(HttpClient client, Guid id) =>
        client.PostAsync($"/api/invoices/{id}/enter-by-hand", null, Cancellation);

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<T>(ApiFactory.Json, Cancellation))!;

    private static async Task AssertProblemAsync(HttpResponseMessage response, HttpStatusCode status, string title)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal(title, (await ReadAsync<ProblemDetails>(response)).Title);
    }

    private sealed record Created(Guid InvoiceId);

    /// <summary>Stores files as usual, but none of them can be opened again.</summary>
    private sealed class UnopenableFiles(IFileStore files) : IFileStore
    {
        public Task<string> SaveAsync(Stream content, CancellationToken ct) => files.SaveAsync(content, ct);

        public Stream OpenRead(string storedName) => throw new UnauthorizedAccessException("No access to the file.");

        public void Delete(string storedName) => files.Delete(storedName);
    }

    /// <summary>The caller goes away at the moment the invoice is being saved.</summary>
    private sealed class CancelWhileSaving(CancellationTokenSource caller) : SaveChangesInterceptor
    {
        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            // The host saves at its start too: only the save of the new invoice counts.
            if (eventData.Context!.ChangeTracker.Entries<Invoice>().Any(e => e.State == EntityState.Added))
            {
                await caller.CancelAsync();
            }

            return result;
        }
    }
}
