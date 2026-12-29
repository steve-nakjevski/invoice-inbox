namespace InvoiceInbox.Api.Data;

public sealed class InvoiceLine
{
    public Guid Id { get; set; }

    public Guid InvoiceId { get; set; }

    /// <summary>The place of the line on the invoice, starting at zero.</summary>
    public int Position { get; set; }

    public string? Description { get; set; }

    public decimal? Quantity { get; set; }

    public decimal? UnitPrice { get; set; }

    public decimal? Amount { get; set; }
}
