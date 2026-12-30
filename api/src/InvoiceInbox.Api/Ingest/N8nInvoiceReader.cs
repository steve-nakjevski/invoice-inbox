using System.Net.Http.Headers;
using System.Text;
using InvoiceInbox.Api.Settings;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Ingest;

/// <summary>Hands an invoice to whatever reads it. The answer comes back later, in a call of its own.</summary>
public interface IInvoiceReader
{
    /// <returns>False when the invoice could not be handed over.</returns>
    Task<bool> SendAsync(Guid invoiceId, string fileName, Stream pdf, CancellationToken ct);
}

/// <summary>Posts the file to the workflow that reads invoices. It never throws, unless the caller cancels.</summary>
public sealed class N8nInvoiceReader : IInvoiceReader
{
    // The sender's file name can hold anything, and the reader has no use for it.
    private const string FileName = "invoice.pdf";

    private readonly HttpClient _http;
    private readonly IngestOptions _ingest;
    private readonly string _model;
    private readonly ILogger<N8nInvoiceReader> _logger;

    public N8nInvoiceReader(
        HttpClient http, IOptions<IngestOptions> ingest, IOptions<AiOptions> ai, ILogger<N8nInvoiceReader> logger)
    {
        _http = http;
        _ingest = ingest.Value;
        _model = ai.Value.Model;
        _logger = logger;
        _http.Timeout = TimeSpan.FromSeconds(_ingest.TimeoutSeconds);
    }

    public async Task<bool> SendAsync(Guid invoiceId, string fileName, Stream pdf, CancellationToken ct)
    {
        try
        {
            var file = new StreamContent(pdf);
            file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
            using var form = new MultipartFormDataContent
            {
                { file, "file", FileName },
                { TextField(invoiceId.ToString()), "invoiceId" },
                { TextField(_model), "model" },
                { TextField(new Uri(_ingest.AppUrlForReader).GetLeftPart(UriPartial.Authority)), "apiBaseUrl" },
            };
            using var request = new HttpRequestMessage(HttpMethod.Post, _ingest.WebhookUrl) { Content = form };
            request.Headers.Add("X-Api-Key", _ingest.SharedKey);

            // Only the status matters, so the body of the answer is not read.
            using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            if (response.IsSuccessStatusCode)
            {
                return true;
            }

            LogNotHandedOver(invoiceId, $"status {(int)response.StatusCode}");
        }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            // Only the kind of error: its message could repeat the address or the key.
            LogNotHandedOver(invoiceId, error.GetType().Name);
        }

        return false;
    }

    // Without a content type, which StringContent would add: n8n takes every part that has one for a file.
    private static ByteArrayContent TextField(string value) => new(Encoding.UTF8.GetBytes(value));

    private void LogNotHandedOver(Guid invoiceId, string reason) =>
        _logger.LogWarning("Invoice {InvoiceId} could not be handed to the reader: {Reason}.", invoiceId, reason);
}
