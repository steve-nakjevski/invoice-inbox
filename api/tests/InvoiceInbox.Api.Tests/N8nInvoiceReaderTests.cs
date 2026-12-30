using System.Net;
using InvoiceInbox.Api.Ingest;
using InvoiceInbox.Api.Settings;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.Net.Http.Headers;

namespace InvoiceInbox.Api.Tests;

public class N8nInvoiceReaderTests(ApiFactory factory)
{
    private const string Key = "made-up-reader-key-0123456789-abcdef";
    private const string Webhook = "http://n8n.test:5678/webhook/invoice-upload";

    private static readonly Guid Id = new("11111111-2222-3333-4444-555555555555");

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Send_PostsFileIdModelAndAppAddress_WithTheKeyHeader_ToTheConfiguredAddress()
    {
        var handler = new RecordingHandler();

        var sent = await SendAsync(Reader(handler));

        Assert.True(sent);
        Assert.Equal(HttpMethod.Post, handler.Method);
        Assert.Equal(Webhook, handler.Address?.AbsoluteUri);
        Assert.Equal(Key, handler.Key);
        Assert.Equal(["apiBaseUrl", "file", "invoiceId", "model"], handler.Parts.Keys.Order(StringComparer.Ordinal));
        Assert.Equal("http://app.test:8080", handler.Parts["apiBaseUrl"].Text);
        Assert.Equal(Id.ToString(), handler.Parts["invoiceId"].Text);
        Assert.Equal("test-model", handler.Parts["model"].Text);
        Assert.Equal("invoice.pdf", handler.Parts["file"].FileName);
        Assert.Equal("application/pdf", handler.Parts["file"].ContentType);
        Assert.Equal(ApiFactory.TinyPdf(), handler.Parts["file"].Bytes);
    }

    [Theory]
    [InlineData("http://app.test:8080")]
    [InlineData(" http://app.test:8080/ ")]
    public async Task Send_SendsTheAppAddressWithoutSlashOrSpaces(string configured)
    {
        var handler = new RecordingHandler();

        await SendAsync(Reader(handler, appUrl: configured));

        Assert.Equal("http://app.test:8080", handler.Parts["apiBaseUrl"].Text);
    }

    // n8n takes every part with a content type for a file.
    [Theory]
    [InlineData("invoiceId")]
    [InlineData("model")]
    [InlineData("apiBaseUrl")]
    public async Task Send_SendsTheTextFieldsWithoutAContentType(string name)
    {
        var handler = new RecordingHandler();

        await SendAsync(Reader(handler));

        Assert.Null(handler.Parts[name].ContentType);
    }

    [Fact]
    public async Task Send_WithAnOddOriginalName_StillSendsTheFile()
    {
        var handler = new RecordingHandler();

        var sent = await SendAsync(Reader(handler), "Rechnung \"ü\"; name=x\r\n.pdf");

        Assert.True(sent);
        Assert.Equal("invoice.pdf", handler.Parts["file"].FileName);
        Assert.Equal(ApiFactory.TinyPdf(), handler.Parts["file"].Bytes);
    }

    [Theory]
    [InlineData(HttpStatusCode.Accepted, true)]
    [InlineData(HttpStatusCode.Found, false)]
    [InlineData(HttpStatusCode.NotFound, false)]
    public async Task Send_ReturnsTrue_OnlyFor2xx(HttpStatusCode answer, bool expected) =>
        Assert.Equal(expected, await SendAsync(Reader(new RecordingHandler { Answer = answer })));

    [Fact]
    public async Task Send_ReturnsFalse_On500() =>
        Assert.False(await SendAsync(Reader(new RecordingHandler { Answer = HttpStatusCode.InternalServerError })));

    [Fact]
    public async Task Send_ReturnsFalse_WhenTheConnectionFails() =>
        Assert.False(await SendAsync(Reader(new RecordingHandler
        {
            Before = _ => throw new HttpRequestException("Connection refused."),
        })));

    [Fact]
    public async Task Send_ReturnsFalse_OnTimeout()
    {
        var handler = new RecordingHandler { Before = token => Task.Delay(Timeout.Infinite, token) };

        var sending = SendAsync(Reader(handler, timeoutSeconds: 1));

        Assert.False(await sending.WaitAsync(TimeSpan.FromSeconds(20), Cancellation));
    }

    [Fact]
    public async Task Send_ReturnsFalse_WhenTheRequestCannotBeBuilt() =>
        Assert.False(await SendAsync(Reader(new RecordingHandler(), appUrl: "not an address")));

    [Fact]
    public async Task Send_WhenTheCallerCancels_Throws()
    {
        using var caller = new CancellationTokenSource();
        var handler = new RecordingHandler
        {
            Before = async token =>
            {
                await caller.CancelAsync();
                token.ThrowIfCancellationRequested();
            },
        };

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => Reader(handler).SendAsync(Id, "invoice.pdf", new MemoryStream(ApiFactory.TinyPdf()), caller.Token));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Send_WhenItFails_LogsTheInvoice_ButNeitherTheKeyNorTheAddress(bool connectionFails)
    {
        var log = new ListLogger();
        using var loggers = new LoggerFactory([log]);
        var handler = new RecordingHandler { Answer = HttpStatusCode.InternalServerError };
        if (connectionFails)
        {
            handler.Before = _ => throw new HttpRequestException($"No connection to {Webhook} with {Key}.");
        }

        await SendAsync(Reader(handler, logger: new Logger<N8nInvoiceReader>(loggers)));

        Assert.Equal(Id, Assert.Single(log.ValuesNamed("InvoiceId")));
        var entry = Assert.Single(log.Entries);
        Assert.Null(entry.Exception);
        Assert.DoesNotContain(Key, entry.Text);
        Assert.DoesNotContain("n8n.test", entry.Text);
    }

    // At the level Information, which is the default as deployed, the framework writes the address of every request.
    [Fact]
    public void TheAddressOfTheReader_IsNotLoggedByTheHttpClient()
    {
        using var log = new ListLogger();
        using var host = factory
            // The start of the host is of no interest here, so keep it out of the test output.
            .HostWith(("Logging:LogLevel:Default", "Information"), ("Logging:Console:LogLevel:Default", "None"))
            .WithWebHostBuilder(builder => builder.ConfigureTestServices(
                services => services.AddSingleton<ILoggerProvider>(log)));
        var logger = host.Services.GetRequiredService<ILoggerFactory>()
            .CreateLogger($"System.Net.Http.HttpClient.{nameof(IInvoiceReader)}.ClientHandler");

        Assert.False(logger.IsEnabled(LogLevel.Information));
        Assert.True(logger.IsEnabled(LogLevel.Warning));
    }

    // A redirect would take the key to another address, and a followed one could end in a 200 without the file.
    [Fact]
    public void TheApiDoesNotFollowRedirectsFromTheReader()
    {
        var handler = factory.Services.GetRequiredService<IHttpMessageHandlerFactory>().CreateHandler(nameof(IInvoiceReader));
        while (handler is DelegatingHandler outer)
        {
            handler = outer.InnerHandler!;
        }

        Assert.False(Assert.IsType<SocketsHttpHandler>(handler).AllowAutoRedirect);
    }

    private static Task<bool> SendAsync(N8nInvoiceReader reader, string fileName = "invoice.pdf") =>
        reader.SendAsync(Id, fileName, new MemoryStream(ApiFactory.TinyPdf()), Cancellation);

    private static N8nInvoiceReader Reader(
        HttpMessageHandler handler,
        string appUrl = "http://app.test:8080/",
        int timeoutSeconds = 10,
        ILogger<N8nInvoiceReader>? logger = null) =>
        new(
            new HttpClient(handler),
            Options.Create(new IngestOptions
            {
                SharedKey = Key,
                WebhookUrl = Webhook,
                AppUrlForReader = appUrl,
                TimeoutSeconds = timeoutSeconds,
            }),
            Options.Create(new AiOptions { Model = "test-model" }),
            logger ?? new Logger<N8nInvoiceReader>(new LoggerFactory()));

    private sealed record Part(string? FileName, string? ContentType, byte[] Bytes)
    {
        public string Text => System.Text.Encoding.UTF8.GetString(Bytes);
    }

    /// <summary>Stands in for n8n and keeps a copy of what it was sent.</summary>
    private sealed class RecordingHandler : HttpMessageHandler
    {
        public HttpStatusCode Answer { get; set; } = HttpStatusCode.OK;

        /// <summary>Runs before the answer, with the token of the request.</summary>
        public Func<CancellationToken, Task>? Before { get; set; }

        public HttpMethod? Method { get; private set; }

        public Uri? Address { get; private set; }

        public string? Key { get; private set; }

        public Dictionary<string, Part> Parts { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Method = request.Method;
            Address = request.RequestUri;
            Key = request.Headers.TryGetValues("X-Api-Key", out var keys) ? string.Join(',', keys) : null;

            var content = request.Content!;
            var boundary = HeaderUtilities.RemoveQuotes(
                MediaTypeHeaderValue.Parse(content.Headers.ContentType!.ToString()).Boundary).Value!;
            var reader = new MultipartReader(boundary, new MemoryStream(await content.ReadAsByteArrayAsync(token)));
            while (await reader.ReadNextSectionAsync(token) is { } section)
            {
                var disposition = ContentDispositionHeaderValue.Parse(section.ContentDisposition);
                using var bytes = new MemoryStream();
                await section.Body.CopyToAsync(bytes, token);
                Parts.Add(
                    HeaderUtilities.RemoveQuotes(disposition.Name).Value!,
                    new Part(HeaderUtilities.RemoveQuotes(disposition.FileName).Value, section.ContentType, bytes.ToArray()));
            }

            if (Before is not null)
            {
                await Before(token);
            }

            return new HttpResponseMessage(Answer);
        }
    }
}
