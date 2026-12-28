namespace InvoiceInbox.Api.Invoices;

public sealed record LineFields(string? Description, decimal? Quantity, decimal? UnitPrice, decimal? Amount);

public sealed record InvoiceFields(
    string? SupplierName,
    string? InvoiceNumber,
    DateOnly? InvoiceDate,
    DateOnly? DueDate,
    string? Currency,
    IReadOnlyList<LineFields> Lines,
    decimal? Subtotal,
    decimal? Tax,
    decimal? Total);
