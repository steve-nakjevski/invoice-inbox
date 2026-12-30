using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

public class UploadTests(ApiFactory factory)
{
    private const string NotAPdf = "Only PDF files can be uploaded.";
    private const int Megabyte = 1024 * 1024;

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Upload_APdf_Returns201_StatusProcessing_AndHandsItToTheReader()
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await UploadAsync(client, ApiFactory.TinyPdf(), "acme-4711.pdf");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var invoice = await ReadSummaryAsync(response);
        Assert.Equal($"/api/invoices/{invoice.Id}", response.Headers.Location?.OriginalString);
        Assert.Equal(InvoiceStatus.Processing, invoice.Status);
        Assert.Equal(InvoiceSource.Upload, invoice.Source);
        Assert.Equal("acme-4711.pdf", invoice.OriginalFileName);
        Assert.Null(invoice.FailureReason);
        Assert.False(invoice.CanRetry);

        var sent = Assert.Single(factory.Reader.Sent);
        Assert.Equal(invoice.Id, sent.Id);
        Assert.Equal("acme-4711.pdf", sent.FileName);
        Assert.Equal(ApiFactory.TinyPdf(), sent.Bytes);

        var stored = await StoredAsync(invoice.Id);
        Assert.Equal(ApiFactory.TinyPdf().Length, stored.FileSizeBytes);
        Assert.Equal(stored.CreatedAt, stored.ProcessingStartedAt);
        Assert.Equal(stored.CreatedAt, stored.UpdatedAt);
        Assert.Null(stored.DecidedAt);
    }

    [Fact]
    public async Task Upload_WhenTheReaderIsUnreachable_Returns201_StatusFailed_WithReason_AndKeepsThePdf()
    {
        using var client = await SignedInAfterResetAsync();
        factory.Reader.Reachable = false;

        using var response = await UploadAsync(client, ApiFactory.TinyPdf());

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var invoice = await ReadSummaryAsync(response);
        Assert.Equal(InvoiceStatus.Failed, invoice.Status);
        Assert.Equal("Could not reach the invoice reader.", invoice.FailureReason);
        Assert.True(invoice.CanRetry);
        Assert.Equal(InvoiceStatus.Failed, (await StoredAsync(invoice.Id)).Status);
        Assert.Equal(ApiFactory.TinyPdf(), await client.GetByteArrayAsync($"/api/invoices/{invoice.Id}/file", Cancellation));
    }

    [Fact]
    public async Task Upload_WhenTheInvoiceChangedWhileSending_AnswersItsCurrentState()
    {
        using var client = await SignedInAfterResetAsync();
        factory.Reader.Reachable = false;
        factory.Reader.WhileSending = async id =>
        {
            await using var scope = factory.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var other = await db.Invoices.SingleAsync(i => i.Id == id, Cancellation);
            other.Status = InvoiceStatus.NeedsReview;
            await db.SaveChangesAsync(Cancellation);
        };

        using var response = await UploadAsync(client, ApiFactory.TinyPdf());

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var invoice = await ReadSummaryAsync(response);
        Assert.Equal(InvoiceStatus.NeedsReview, invoice.Status);
        Assert.Null(invoice.FailureReason);
    }

    [Fact]
    public async Task Upload_WhenTheAnswerArrivesWhileSending_AnswersTheCurrentState()
    {
        using var client = await SignedInAfterResetAsync();
        factory.Reader.WhileSending = factory.AnswerAsync;

        using var response = await UploadAsync(client, ApiFactory.TinyPdf());

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var invoice = await ReadSummaryAsync(response);
        Assert.Equal(InvoiceStatus.NeedsReview, invoice.Status);
        Assert.Equal("Blue Harbor Supplies", invoice.SupplierName);
        Assert.Equal("unknownSupplier", Assert.Single(invoice.Problems).Code);
    }

    [Fact]
    public async Task Upload_FileWithoutPdfHeader_Returns400_AndStoresNothing()
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await UploadAsync(client, Encoding.ASCII.GetBytes("Only some text, no invoice."));

        await AssertRefusedAsync(response, HttpStatusCode.BadRequest, NotAPdf);
        await AssertNothingStoredAsync(client);
    }

    [Fact]
    public async Task Upload_EmptyFile_Returns400()
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await UploadAsync(client, []);

        await AssertRefusedAsync(response, HttpStatusCode.BadRequest, NotAPdf);
        await AssertNothingStoredAsync(client);
    }

    [Fact]
    public async Task Upload_WithoutAFilePart_Returns400_AndStoresNothing()
    {
        using var client = await SignedInAfterResetAsync();
        using var form = new MultipartFormDataContent { { new StringContent("text"), "note" } };

        using var response = await client.PostAsync("/api/invoices", form, Cancellation);

        await AssertRefusedAsync(response, HttpStatusCode.BadRequest, NotAPdf);
        await AssertNothingStoredAsync(client);
    }

    [Fact]
    public async Task Upload_OverTheLimit_Returns413()
    {
        await factory.ResetAsync();
        await using var host = factory.HostWith(("Storage:MaxUploadMb", "1"));
        using var client = await ApiFactory.SignedInClientAsync(host);

        using var response = await UploadAsync(client, PdfOfSize(Megabyte + 1));

        await AssertRefusedAsync(response, HttpStatusCode.RequestEntityTooLarge, "The file is larger than 1 MB.");
        await AssertNothingStoredAsync(client);
    }

    [Fact]
    public async Task Upload_ExactlyAtTheLimit_IsAccepted()
    {
        await factory.ResetAsync();
        await using var host = factory.HostWith(("Storage:MaxUploadMb", "1"));
        using var client = await ApiFactory.SignedInClientAsync(host);

        using var response = await UploadAsync(client, PdfOfSize(Megabyte));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal(Megabyte, Assert.Single(factory.Reader.Sent).Bytes.Length);
    }

    [Fact]
    public async Task Upload_WithoutSignIn_Returns401()
    {
        await factory.ResetAsync();
        using var client = factory.CreateClient();

        using var response = await UploadAsync(client, ApiFactory.TinyPdf());

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
    }

    [Fact]
    public async Task Upload_MarkedCrossSite_IsRefused_AndStoresNothing()
    {
        await factory.ResetAsync();
        // As deployed: in development the refusal is also thrown and logged with its stack trace.
        await using var host = factory.HostWith(("environment", "Production"));
        using var client = await ApiFactory.SignedInClientAsync(host);
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "cross-site");

        using var response = await UploadAsync(client, ApiFactory.TinyPdf());

        Assert.Contains(response.StatusCode, new[] { HttpStatusCode.BadRequest, HttpStatusCode.Forbidden });
        await AssertNothingStoredAsync(client);

        // The same upload without the header is accepted, so it is the header that got it refused.
        client.DefaultRequestHeaders.Remove("Sec-Fetch-Site");
        using var unmarked = await UploadAsync(client, ApiFactory.TinyPdf());
        Assert.Equal(HttpStatusCode.Created, unmarked.StatusCode);
    }

    [Fact]
    public async Task Upload_UsesAGeneratedStoredName_NotTheClientName()
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await UploadAsync(client, ApiFactory.TinyPdf(), @"..\..\evil.pdf");

        var invoice = await ReadSummaryAsync(response);
        Assert.Equal(@"..\..\evil.pdf", invoice.OriginalFileName);
        var stored = await StoredAsync(invoice.Id);
        Assert.True(Guid.TryParseExact(stored.StoredFileName, "N", out _), stored.StoredFileName);
        Assert.Equal(stored.StoredFileName, Path.GetFileName(Assert.Single(Directory.GetFiles(factory.StorageFolder))));
    }

    [Fact]
    public async Task Upload_WithControlCharactersInTheName_Returns201_AndStoresACleanedName()
    {
        using var client = await SignedInAfterResetAsync();
        var file = new ByteArrayContent(ApiFactory.TinyPdf());
        file.Headers.TryAddWithoutValidation("Content-Disposition", "form-data; name=\"file\"; filename*=UTF-8''a%00b%0D%0AX.pdf");
        using var form = new MultipartFormDataContent();
        form.Add(file);

        using var response = await client.PostAsync("/api/invoices", form, Cancellation);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal("abX.pdf", (await ReadSummaryAsync(response)).OriginalFileName);
    }

    [Fact]
    public async Task File_WithoutSignIn_Returns401()
    {
        using var signedIn = await SignedInAfterResetAsync();
        using var upload = await UploadAsync(signedIn, ApiFactory.TinyPdf());
        var invoice = await ReadSummaryAsync(upload);
        using var client = factory.CreateClient();

        using var response = await client.GetAsync($"/api/invoices/{invoice.Id}/file", Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task File_ReturnsThePdfInline_WithNoSniff()
    {
        using var client = await SignedInAfterResetAsync();
        using var upload = await UploadAsync(client, ApiFactory.TinyPdf(), "acme-4711.pdf");
        var path = $"/api/invoices/{(await ReadSummaryAsync(upload)).Id}/file";

        using var response = await client.GetAsync(path, Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/pdf", response.Content.Headers.ContentType?.ToString());
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.False(response.Content.Headers.Contains("Content-Disposition"));
        Assert.Equal(new CacheControlHeaderValue { Private = true, NoStore = true }, response.Headers.CacheControl);
        Assert.Equal(ApiFactory.TinyPdf(), await response.Content.ReadAsByteArrayAsync(Cancellation));

        using var partRequest = new HttpRequestMessage(HttpMethod.Get, path) { Headers = { Range = new RangeHeaderValue(0, 4) } };
        using var part = await client.SendAsync(partRequest, Cancellation);
        Assert.Equal(HttpStatusCode.PartialContent, part.StatusCode);
        Assert.Equal("%PDF-", await part.Content.ReadAsStringAsync(Cancellation));
        Assert.Equal(new CacheControlHeaderValue { Private = true, NoStore = true }, part.Headers.CacheControl);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task File_WhenTheStoredPdfIsMissing_Returns404_SayingSo(bool folderIsMissing)
    {
        using var client = await SignedInAfterResetAsync();
        using var upload = await UploadAsync(client, ApiFactory.TinyPdf());
        var id = (await ReadSummaryAsync(upload)).Id;
        File.Delete(Assert.Single(Directory.GetFiles(factory.StorageFolder)));
        try
        {
            if (folderIsMissing)
            {
                Directory.Delete(factory.StorageFolder);
            }

            using var response = await client.GetAsync($"/api/invoices/{id}/file", Cancellation);

            await AssertRefusedAsync(response, HttpStatusCode.NotFound, "The stored PDF could not be opened.");
        }
        finally
        {
            // The other tests use the same folder.
            Directory.CreateDirectory(factory.StorageFolder);
        }
    }

    [Fact]
    public async Task Create_WhenTheRowCannotBeSaved_DeletesTheStoredFile()
    {
        await factory.ResetAsync();
        // The error is expected here, so keep it out of the test output.
        await using var host = factory.HostWith(
            ("ConnectionStrings:Default", factory.NewDatabase()),
            ("Logging:LogLevel:Microsoft.EntityFrameworkCore", "None"));
        await using var scope = host.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database
            .ExecuteSqlRawAsync("DROP TABLE \"Invoices\" CASCADE", Cancellation);
        var service = scope.ServiceProvider.GetRequiredService<InvoiceService>();

        await Assert.ThrowsAsync<DbUpdateException>(() => service.CreateAsync(
            new MemoryStream(ApiFactory.TinyPdf()), "acme.pdf", InvoiceSource.Upload, Cancellation));

        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
    }

    [Theory]
    [InlineData("../evil")]
    [InlineData("acme.pdf")]
    [InlineData("")]
    [InlineData("0123456789ABCDEF0123456789ABCDEF")]
    [InlineData("01234567-89ab-cdef-0123-456789abcdef")]
    public async Task FileStore_RefusesANameItDidNotGenerate(string name)
    {
        await factory.ResetAsync();
        var store = factory.Services.GetRequiredService<IFileStore>();

        Assert.Throws<ArgumentException>(() => store.OpenRead(name));
        Assert.Throws<ArgumentException>(() => store.Delete(name));
    }

    [Fact]
    public async Task FileStore_WhenWritingFails_LeavesNoFile()
    {
        await factory.ResetAsync();
        var store = factory.Services.GetRequiredService<IFileStore>();

        await Assert.ThrowsAsync<IOException>(() => store.SaveAsync(new BreakingStream(), Cancellation));

        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(1019, true)]
    [InlineData(1020, false)]
    public void PdfSniffer_LooksForTheHeaderInTheFirst1024Bytes(int bytesBefore, bool expected) =>
        Assert.Equal(expected, PdfSniffer.LooksLikePdf(Encoding.ASCII.GetBytes(new string(' ', bytesBefore) + "%PDF-1.4")));

    [Theory]
    [InlineData(" acme  ltd ", "ACME LTD")]
    [InlineData("acme\t\r\n ltd", "ACME LTD")]
    [InlineData("acme \u200b ltd\0", "ACME LTD")]
    [InlineData("", null)]
    [InlineData("   ", null)]
    [InlineData("\u202e", null)]
    [InlineData(null, null)]
    public void Keys_Normalize(string? value, string? expected) => Assert.Equal(expected, Keys.Normalize(value));

    public static TheoryData<string?, string> FileNames => new()
    {
        { "a\0b.pdf", "ab.pdf" },
        { " acme\r\n.pdf ", "acme.pdf" },
        { "acme\u202efdp.exe", "acmefdp.exe" },
        { new string('a', 5000), new string('a', 200) },
        { new string('a', 199) + "\U0001F4C4.pdf", new string('a', 199) },
        { "", "invoice.pdf" },
        { " \r\n ", "invoice.pdf" },
        { null, "invoice.pdf" },
    };

    [Theory]
    [MemberData(nameof(FileNames))]
    public void CleanFileName_DropsControlCharacters_AndCutsLongNames(string? name, string expected) =>
        Assert.Equal(expected, Keys.CleanFileName(name));

    private async Task<HttpClient> SignedInAfterResetAsync()
    {
        await factory.ResetAsync();
        return await factory.SignedInClientAsync();
    }

    private static async Task<HttpResponseMessage> UploadAsync(HttpClient client, byte[] bytes, string fileName = "invoice.pdf")
    {
        using var form = new MultipartFormDataContent { { new ByteArrayContent(bytes), "file", fileName } };
        return await client.PostAsync("/api/invoices", form, Cancellation);
    }

    private static byte[] PdfOfSize(int size)
    {
        var bytes = new byte[size];
        "%PDF-1.4\n"u8.CopyTo(bytes);
        return bytes;
    }

    private static async Task<InvoiceSummaryDto> ReadSummaryAsync(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<InvoiceSummaryDto>(ApiFactory.Json, Cancellation))!;

    private static async Task AssertRefusedAsync(HttpResponseMessage response, HttpStatusCode status, string title)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>(Cancellation);
        Assert.Equal(title, problem?.Title);
    }

    private async Task AssertNothingStoredAsync(HttpClient client)
    {
        var list = await client.GetFromJsonAsync<InvoiceListDto>("/api/invoices", ApiFactory.Json, Cancellation);

        Assert.Equal(new StatusCountsDto(0, 0, 0, 0, 0), list!.Counts);
        Assert.Empty(Directory.GetFiles(factory.StorageFolder));
        Assert.Empty(factory.Reader.Sent);
    }

    private async Task<Invoice> StoredAsync(Guid id)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Invoices
            .AsNoTracking().SingleAsync(i => i.Id == id, Cancellation);
    }

    /// <summary>Gives a few bytes and then fails, like a connection that breaks.</summary>
    private sealed class BreakingStream : MemoryStream
    {
        private bool _read;

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            if (_read)
            {
                throw new IOException("The connection broke.");
            }

            _read = true;
            buffer.Span[0] = (byte)'%';
            return ValueTask.FromResult(1);
        }

        public override Task CopyToAsync(Stream destination, int bufferSize, CancellationToken cancellationToken) =>
            CopyInPiecesAsync(destination, cancellationToken);

        private async Task CopyInPiecesAsync(Stream destination, CancellationToken cancellationToken)
        {
            var buffer = new byte[16];
            int count;
            while ((count = await ReadAsync(buffer, cancellationToken)) > 0)
            {
                await destination.WriteAsync(buffer.AsMemory(0, count), cancellationToken);
            }
        }
    }
}
