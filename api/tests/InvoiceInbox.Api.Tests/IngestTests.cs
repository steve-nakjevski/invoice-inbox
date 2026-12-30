using System.Net;
using System.Net.Http.Json;
using System.Text;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace InvoiceInbox.Api.Tests;

public class IngestTests(ApiFactory factory)
{
    private const int Megabyte = 1024 * 1024;
    private const string NotWaiting = "This invoice is not waiting for an answer.";
    private const string Fallback = "The invoice reader reported a problem.";

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Answer_Clean_MovesTheInvoiceToNeedsReview_WithFieldsAndNoBlockingProblem()
    {
        var id = await NewProcessingAfterResetAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        using var reader = factory.ReaderClient();

        using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var detail = await DetailAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, detail.Status);
        Assert.Equal("Blue Harbor Supplies", detail.SupplierName);
        Assert.Equal("BH-1001", detail.InvoiceNumber);
        Assert.Equal(new DateOnly(2026, 12, 1), detail.InvoiceDate);
        Assert.Equal(new DateOnly(2026, 12, 31), detail.DueDate);
        Assert.Equal("EUR", detail.Currency);
        Assert.Equal(260m, detail.Subtotal);
        Assert.Equal(49.4m, detail.Tax);
        Assert.Equal(309.4m, detail.Total);
        Assert.Equal(
            [new LineDto("A4 copy paper, box", 10m, 24.5m, 245m), new LineDto("Delivery", 1m, 15m, 15m)],
            detail.Lines);
        Assert.Equal("unknownSupplier", Assert.Single(detail.Problems).Code);
        Assert.True(detail.CanApprove);
        Assert.Null(detail.FailureReason);
        Assert.False(detail.EnteredByHand);

        var stored = await factory.StoredAsync(id);
        Assert.Equal("BLUE HARBOR SUPPLIES", stored.SupplierKey);
        Assert.Equal("BH-1001", stored.InvoiceNumberKey);
        Assert.True(stored.UpdatedAt > stored.CreatedAt);
    }

    [Fact]
    public async Task Answer_TotalsMismatch_NeedsReview_WithATotalsProblem_AndCannotBeApproved()
    {
        await factory.ResetAsync();

        var detail = await DetailAsync(await factory.NewInReviewAsync("totals-mismatch.json"));

        Assert.Equal(InvoiceStatus.NeedsReview, detail.Status);
        Assert.Contains(detail.Problems, p => p is { Code: "totalsMismatch", Level: ProblemLevel.Blocking });
        Assert.False(detail.CanApprove);
    }

    [Fact]
    public async Task Answer_LinePricesIncludeTax_NeedsReview_WithTheTaxNote_AndCanBeApproved()
    {
        await factory.ResetAsync();

        var detail = await DetailAsync(await factory.NewInReviewAsync("tax-included.json"));

        Assert.Equal(InvoiceStatus.NeedsReview, detail.Status);
        Assert.Contains(detail.Problems, p => p is { Code: "taxIncluded", Level: ProblemLevel.Note });
        Assert.DoesNotContain(detail.Problems, p => p.Level == ProblemLevel.Blocking);
        Assert.True(detail.CanApprove);
    }

    [Fact]
    public async Task Answer_Refusal_MovesTheInvoiceToFailed_WithTheReason_AndKeepsThePdf()
    {
        var id = await NewProcessingAfterResetAsync();
        // The warning is expected here, so keep it out of the test output.
        await using var host = factory.HostWith(("Logging:Console:LogLevel:InvoiceInbox.Api.Ingest", "None"));
        using var reader = ApiFactory.ReaderClient(host);

        using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("refusal.json"));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var detail = await DetailAsync(id);
        Assert.Equal(InvoiceStatus.Failed, detail.Status);
        Assert.Equal("The AI declined to read this file.", detail.FailureReason);
        Assert.Empty(detail.Lines);
        using var client = await factory.SignedInClientAsync();
        Assert.Equal(ApiFactory.TinyPdf(), await client.GetByteArrayAsync($"/api/invoices/{id}/file", Cancellation));
    }

    [Fact]
    public async Task Answer_NotUnderstood_LogsOneWarning_WithTheInvoiceAndTheReason_ButNotTheContent()
    {
        var id = await NewProcessingAfterResetAsync();
        var log = new ListLogger();
        await using var host = factory
            // The warning is expected here, so keep it out of the test output.
            .HostWith(("Logging:Console:LogLevel:InvoiceInbox.Api.Ingest", "None"))
            .WithWebHostBuilder(builder => builder.ConfigureTestServices(
                services => services.AddSingleton<ILoggerProvider>(log)));
        using var reader = ApiFactory.ReaderClient(host);

        using var response = await reader.PostAnswerAsync(id, """{"content":"Blue Harbor Supplies"}""");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        const string reason = "The reader's answer could not be understood.";
        Assert.Equal(reason, (await factory.StoredAsync(id)).FailureReason);
        var warning = Assert.Single(log.Entries, entry => entry.Level >= LogLevel.Warning);
        Assert.Equal(LogLevel.Warning, warning.Level);
        Assert.Null(warning.Exception);
        Assert.Contains(id.ToString(), warning.Text, StringComparison.Ordinal);
        Assert.Contains(reason, warning.Text, StringComparison.Ordinal);
        Assert.DoesNotContain(log.Entries, entry => entry.Text.Contains("Blue Harbor", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Answer_WithLongTextsAndAnExactUnitPrice_KeepsThePrice_AndLeavesTheTextsEmpty()
    {
        await factory.ResetAsync();

        var id = await factory.NewInReviewAsync(edit: fields =>
        {
            fields["invoiceNumber"] = new string('1', 101);
            fields["lineItems"]![0]!["description"] = new string('a', 501);
            fields["lineItems"]![0]!["unitPrice"] = 24.1234m;
        });

        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Null(stored.InvoiceNumber);
        Assert.Null(stored.InvoiceNumberKey);
        Assert.Null(stored.Lines[0].Description);
        Assert.Equal(24.1234m, stored.Lines[0].UnitPrice);
        Assert.Equal(245m, stored.Lines[0].Amount);
        Assert.Equal("Delivery", stored.Lines[1].Description);
    }

    [Fact]
    public async Task Answer_ForInvoiceThatIsNotProcessing_Returns409_AndChangesNothing()
    {
        await factory.ResetAsync();
        var id = await factory.NewInReviewAsync();
        var first = await factory.StoredAsync(id);
        var problems = (await DetailAsync(id)).Problems;
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        using var reader = factory.ReaderClient();

        using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("totals-mismatch.json"));

        await AssertProblemAsync(response, HttpStatusCode.Conflict, NotWaiting);
        var second = await factory.StoredAsync(id);
        Assert.Equal(first.SupplierName, second.SupplierName);
        Assert.Equal(first.InvoiceNumber, second.InvoiceNumber);
        Assert.Equal(first.Total, second.Total);
        Assert.Equal(first.Lines.Count, second.Lines.Count);
        Assert.Equal(first.UpdatedAt, second.UpdatedAt);
        Assert.Equal(problems, (await DetailAsync(id)).Problems);
    }

    [Theory]
    [InlineData(InvoiceStatus.NeedsReview)]
    [InlineData(InvoiceStatus.Approved)]
    [InlineData(InvoiceStatus.Rejected)]
    [InlineData(InvoiceStatus.Failed)]
    public async Task Answer_ForEachStatusButProcessing_Returns409(InvoiceStatus status)
    {
        var id = await NewProcessingAfterResetAsync();
        await SetStatusAsync(id, status);
        var before = await factory.StoredAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        using var reader = factory.ReaderClient();

        using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        await AssertProblemAsync(response, HttpStatusCode.Conflict, NotWaiting);
        var after = await factory.StoredAsync(id);
        Assert.Equal(status, after.Status);
        Assert.Null(after.SupplierName);
        Assert.Empty(after.Lines);
        Assert.Equal(before.UpdatedAt, after.UpdatedAt);
    }

    [Fact]
    public async Task Answer_TwoAtTheSameMoment_OneGets204_TheOtherGets409_AndTheLinesAreStoredOnce()
    {
        var id = await NewProcessingAfterResetAsync();
        // Holds each save until both requests have read the invoice and want to write it.
        var bothSaving = new SaveTogether(2);
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(
            services => services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(bothSaving))));
        using var reader = ApiFactory.ReaderClient(host);

        var responses = await Task.WhenAll(
            reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json")),
            reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json")));

        var lost = Assert.Single(responses, r => r.StatusCode != HttpStatusCode.NoContent);
        await AssertProblemAsync(lost, HttpStatusCode.Conflict, "The invoice was changed in the meantime.");
        Assert.Equal(2, (await factory.StoredAsync(id)).Lines.Count);
        Array.ForEach(responses, r => r.Dispose());
    }

    [Fact]
    public async Task Answer_ThatLosesTheRace_Returns409_AndWritesNoCapture()
    {
        var id = await NewProcessingAfterResetAsync();
        var parent = Directory.CreateTempSubdirectory("invoice-inbox-captures-");
        try
        {
            var folder = Path.Combine(parent.FullName, "answers");
            await using var host = factory
                .HostWith(("Ingest:CaptureFolder", folder))
                .WithWebHostBuilder(builder => builder.ConfigureTestServices(services => services.ConfigureDbContext<AppDbContext>(
                    options => options.AddInterceptors(new SomeoneElseSavesFirst(factory)))));
            using var reader = ApiFactory.ReaderClient(host);

            using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

            await AssertProblemAsync(response, HttpStatusCode.Conflict, "The invoice was changed in the meantime.");
            Assert.False(Directory.Exists(folder));
        }
        finally
        {
            parent.Delete(recursive: true);
        }
    }

    [Fact]
    public async Task Failure_ThatLosesTheRace_Returns409_AndLogsNoDetail()
    {
        var id = await NewProcessingAfterResetAsync();
        var log = new ListLogger();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<ILoggerProvider>(log);
            services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(new SomeoneElseSavesFirst(factory)));
        }));
        using var reader = ApiFactory.ReaderClient(host);

        using var response = await reader.PostAsJsonAsync(
            $"/api/ingest/{id}/failure", new { reason = "Busy.", detail = "Timed out." }, Cancellation);

        await AssertProblemAsync(response, HttpStatusCode.Conflict, "The invoice was changed in the meantime.");
        Assert.Empty(log.ValuesNamed("Detail"));
        Assert.Equal(InvoiceStatus.Processing, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Answer_ForAnUnknownInvoice_Returns404()
    {
        await factory.ResetAsync();
        using var reader = factory.ReaderClient();

        using var response = await reader.PostAnswerAsync(Guid.NewGuid(), TestInvoices.Answer("clean.json"));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Answer_LargerThanOneMegabyte_Returns413(bool lengthIsAnnounced)
    {
        var id = await NewProcessingAfterResetAsync();
        using var reader = factory.ReaderClient();
        using var content = JsonOfSize(Megabyte + 1, lengthIsAnnounced);

        using var response = await reader.PostAsync($"/api/ingest/{id}/answer", content, Cancellation);

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal(InvoiceStatus.Processing, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Answer_OfExactlyOneMegabyte_IsAccepted()
    {
        var id = await NewProcessingAfterResetAsync();
        using var reader = factory.ReaderClient();
        using var content = JsonOfSize(Megabyte, lengthIsAnnounced: true);

        using var response = await reader.PostAsync($"/api/ingest/{id}/answer", content, Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public async Task Answer_WithoutTheKey_Returns401()
    {
        var id = await NewProcessingAfterResetAsync();
        using var client = factory.CreateClient();

        using var response = await client.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(InvoiceStatus.Processing, (await factory.StoredAsync(id)).Status);
    }

    [Theory]
    [InlineData("wrong-key-0123456789-0123456789-0123")]
    [InlineData("TEST-SHARED-KEY-0123456789-0123456789")]
    [InlineData("test-shared-key-0123456789-012345678")]
    [InlineData("")]
    public async Task Answer_WithAWrongKey_Returns401(string key)
    {
        var id = await NewProcessingAfterResetAsync();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.TryAddWithoutValidation("X-Api-Key", key);

        using var response = await client.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(InvoiceStatus.Processing, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Answer_WithASignInCookieButNoKey_Returns401()
    {
        var id = await NewProcessingAfterResetAsync();
        using var client = await factory.SignedInClientAsync();

        using var response = await client.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/ingest/email")]
    [InlineData("/api/ingest/6f9619ff-8b86-4011-b42d-00c04fc964ff/failure")]
    public async Task EmailAndFailure_WithASignInCookieButNoKey_Return401(string path)
    {
        await factory.ResetAsync();
        using var client = await factory.SignedInClientAsync();
        // Each endpoint gets the kind of body it takes: another kind is turned away before the key is looked at.
        using HttpContent body = path.EndsWith("email", StringComparison.Ordinal)
            ? new MultipartFormDataContent { { new ByteArrayContent(ApiFactory.TinyPdf()), "file", "a.pdf" } }
            : JsonContent.Create(new { reason = "Busy." });

        using var response = await client.PostAsync(path, body, Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
    }

    [Fact]
    public async Task Invoices_WithTheKeyButNoCookie_Returns401()
    {
        await factory.ResetAsync();
        using var reader = factory.ReaderClient();

        using var response = await reader.GetAsync("/api/invoices", Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Failure_MovesTheInvoiceToFailed_WithTheCleanedReason()
    {
        var id = await NewProcessingAfterResetAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await PostFailureAsync(id, new { reason = new string('a', 1000) });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Failed, stored.Status);
        Assert.Equal(Fallback, stored.FailureReason);
        Assert.True(stored.UpdatedAt > stored.CreatedAt);
    }

    [Theory]
    [InlineData("  The AI service\r\n is busy.\0 ", "The AI service is busy.")]
    [InlineData("   ", Fallback)]
    [InlineData(null, Fallback)]
    public async Task Failure_WithAShortReason_StoresItTrimmed(string? reason, string expected)
    {
        var id = await NewProcessingAfterResetAsync();

        using var response = await PostFailureAsync(id, new { reason });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(expected, (await factory.StoredAsync(id)).FailureReason);
    }

    [Fact]
    public async Task Failure_LogsTheDetail_WithoutControlCharacters_AndCut()
    {
        var id = await NewProcessingAfterResetAsync();
        var log = new ListLogger();
        await using var host = factory
            // The warning is expected here, so keep it out of the test output.
            .HostWith(("Logging:Console:LogLevel:InvoiceInbox.Api.Ingest", "None"))
            .WithWebHostBuilder(builder => builder.ConfigureTestServices(
                services => services.AddSingleton<ILoggerProvider>(log)));
        using var reader = ApiFactory.ReaderClient(host);

        using var response = await reader.PostAsJsonAsync(
            $"/api/ingest/{id}/failure", new { reason = "Busy.", detail = "a\r\nb\u202ec" + new string('d', 2000) }, Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var detail = Assert.Single(log.ValuesNamed("Detail"));
        Assert.Equal("a  b c" + new string('d', 994), detail);
    }

    [Fact]
    public async Task Failure_ForInvoiceThatIsNotProcessing_Returns409_AndChangesNothing()
    {
        await factory.ResetAsync();
        var id = await factory.NewInReviewAsync();
        var before = await factory.StoredAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await PostFailureAsync(id, new { reason = "Too late." });

        await AssertProblemAsync(response, HttpStatusCode.Conflict, NotWaiting);
        var after = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, after.Status);
        Assert.Null(after.FailureReason);
        Assert.Equal(before.UpdatedAt, after.UpdatedAt);
    }

    [Fact]
    public async Task Failure_ForAnUnknownInvoice_Returns404()
    {
        await factory.ResetAsync();

        using var response = await PostFailureAsync(Guid.NewGuid(), new { reason = "Busy." });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Email_APdf_Returns201_WithInvoiceIdAndTheConfiguredModel_AndDoesNotCallTheReader()
    {
        await factory.ResetAsync();

        using var response = await PostEmailAsync(ApiFactory.TinyPdf());

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = await response.Content.ReadFromJsonAsync<Created>(ApiFactory.Json, Cancellation);
        Assert.Equal("test-model", created!.Model);
        Assert.Equal($"/api/invoices/{created.InvoiceId}", response.Headers.Location?.OriginalString);
        var stored = await factory.StoredAsync(created.InvoiceId);
        Assert.Equal(InvoiceStatus.Processing, stored.Status);
        Assert.Equal(InvoiceSource.Email, stored.Source);
        Assert.Equal("mail.pdf", stored.OriginalFileName);
        Assert.Empty(factory.Reader.Sent);
    }

    [Fact]
    public async Task Email_NotAPdf_Returns400()
    {
        await factory.ResetAsync();

        using var response = await PostEmailAsync(Encoding.ASCII.GetBytes("Only some text."));

        await AssertProblemAsync(response, HttpStatusCode.BadRequest, "Only PDF files can be uploaded.");
        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
    }

    [Fact]
    public async Task Email_OverTheLimit_Returns413()
    {
        await factory.ResetAsync();
        await using var host = factory.HostWith(("Storage:MaxUploadMb", "1"));
        using var reader = ApiFactory.ReaderClient(host);
        var pdf = new byte[Megabyte + 1];
        "%PDF-1.4\n"u8.CopyTo(pdf);
        using var form = new MultipartFormDataContent { { new ByteArrayContent(pdf), "file", "mail.pdf" } };

        using var response = await reader.PostAsync("/api/ingest/email", form, Cancellation);

        await AssertProblemAsync(response, HttpStatusCode.RequestEntityTooLarge, "The file is larger than 1 MB.");
        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
    }

    [Fact]
    public async Task Answer_TwoInvoicesSameSupplierAndNumber_SecondShowsDuplicateWarning()
    {
        await factory.ResetAsync();
        await factory.NewInReviewAsync(edit: fields => fields["invoiceNumber"] = "ACME-1");

        var second = await factory.NewInReviewAsync(edit: fields => fields["invoiceNumber"] = " acme-1 ");

        Assert.Contains((await DetailAsync(second)).Problems, p => p.Code == "duplicateInvoice");
    }

    [Fact]
    public async Task Answer_TwoInvoicesWithoutANumber_AreNotDuplicates()
    {
        await factory.ResetAsync();
        await factory.NewInReviewAsync("missing-invoice-number.json");

        var second = await factory.NewInReviewAsync("missing-invoice-number.json");

        Assert.DoesNotContain((await DetailAsync(second)).Problems, p => p.Code == "duplicateInvoice");
    }

    [Fact]
    public async Task Answer_WithCaptureFolderSet_WritesTheRawBody()
    {
        var id = await NewProcessingAfterResetAsync();
        var parent = Directory.CreateTempSubdirectory("invoice-inbox-captures-");
        try
        {
            var folder = Path.Combine(parent.FullName, "answers");
            await using var host = factory.HostWith(("Ingest:CaptureFolder", folder));
            using var reader = ApiFactory.ReaderClient(host);
            var answer = TestInvoices.Answer("clean.json");

            using var response = await reader.PostAnswerAsync(id, answer);
            using var again = await reader.PostAnswerAsync(id, TestInvoices.Answer("refusal.json"));

            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
            var file = Assert.Single(Directory.GetFiles(folder));
            Assert.Equal($"{id}.json", Path.GetFileName(file));
            Assert.Equal(Encoding.UTF8.GetBytes(answer), await File.ReadAllBytesAsync(file, Cancellation));
        }
        finally
        {
            parent.Delete(recursive: true);
        }
    }

    [Fact]
    public async Task Answer_ForAnUnknownInvoice_WritesNoCapture()
    {
        await factory.ResetAsync();
        var parent = Directory.CreateTempSubdirectory("invoice-inbox-captures-");
        try
        {
            var folder = Path.Combine(parent.FullName, "answers");
            await using var host = factory.HostWith(("Ingest:CaptureFolder", folder));
            using var reader = ApiFactory.ReaderClient(host);

            using var response = await reader.PostAnswerAsync(Guid.NewGuid(), TestInvoices.Answer("clean.json"));

            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            Assert.False(Directory.Exists(folder));
        }
        finally
        {
            parent.Delete(recursive: true);
        }
    }

    [Fact]
    public async Task Answer_WhenTheCaptureCannotBeWritten_IsStillAccepted()
    {
        var id = await NewProcessingAfterResetAsync();
        var notAFolder = Path.GetTempFileName();
        try
        {
            await using var host = factory.HostWith(
                ("Ingest:CaptureFolder", notAFolder),
                // The warning is expected here, so keep it out of the test output.
                ("Logging:LogLevel:InvoiceInbox.Api.Ingest", "None"));
            using var reader = ApiFactory.ReaderClient(host);

            using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            Assert.Equal(InvoiceStatus.NeedsReview, (await factory.StoredAsync(id)).Status);
        }
        finally
        {
            File.Delete(notAFolder);
        }
    }

    private async Task<Guid> NewProcessingAfterResetAsync()
    {
        await factory.ResetAsync();
        return await factory.NewProcessingAsync();
    }

    private async Task<InvoiceDetailDto> DetailAsync(Guid id)
    {
        using var client = await factory.SignedInClientAsync();
        return (await client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{id}", ApiFactory.Json, Cancellation))!;
    }

    private async Task SetStatusAsync(Guid id, InvoiceStatus status)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        (await db.Invoices.SingleAsync(i => i.Id == id, Cancellation)).Status = status;
        await db.SaveChangesAsync(Cancellation);
    }

    private async Task<HttpResponseMessage> PostFailureAsync(Guid id, object body)
    {
        using var reader = factory.ReaderClient();
        return await reader.PostAsJsonAsync($"/api/ingest/{id}/failure", body, Cancellation);
    }

    private async Task<HttpResponseMessage> PostEmailAsync(byte[] bytes)
    {
        using var reader = factory.ReaderClient();
        using var form = new MultipartFormDataContent { { new ByteArrayContent(bytes), "file", "mail.pdf" } };
        return await reader.PostAsync("/api/ingest/email", form, Cancellation);
    }

    /// <summary>A readable answer, padded with white space, which JSON allows.</summary>
    private static HttpContent JsonOfSize(int size, bool lengthIsAnnounced)
    {
        var bytes = new byte[size];
        bytes.AsSpan().Fill((byte)' ');
        Encoding.UTF8.GetBytes(TestInvoices.Answer("clean.json")).CopyTo(bytes, 0);
        return lengthIsAnnounced ? new ByteArrayContent(bytes) : new UnannouncedContent(bytes);
    }

    private static async Task AssertProblemAsync(HttpResponseMessage response, HttpStatusCode status, string title)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(title, (await response.Content.ReadFromJsonAsync<ProblemDetails>(Cancellation))?.Title);
    }

    private sealed record Created(Guid InvoiceId, string Model);
}
