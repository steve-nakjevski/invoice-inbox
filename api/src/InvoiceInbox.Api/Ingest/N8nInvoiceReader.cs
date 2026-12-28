namespace InvoiceInbox.Api.Ingest;

/// <summary>Hands an invoice to whatever reads it. The answer comes back later, in a call of its own.</summary>
public interface IInvoiceReader
{
    /// <returns>False when the invoice could not be handed over.</returns>
    Task<bool> SendAsync(Guid invoiceId, string fileName, Stream pdf, CancellationToken ct);
}

/// <summary>Stands in until the connection to the reader is built: nothing can be handed over.</summary>
internal sealed class UnconnectedInvoiceReader : IInvoiceReader
{
    public Task<bool> SendAsync(Guid invoiceId, string fileName, Stream pdf, CancellationToken ct) => Task.FromResult(false);
}
