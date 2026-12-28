using InvoiceInbox.Api.Data;

namespace InvoiceInbox.Api.Invoices;

/// <summary>An invoice as the list shows it.</summary>
public sealed record InvoiceSummaryDto(
    Guid Id,
    InvoiceStatus Status,
    InvoiceSource Source,
    string OriginalFileName,
    string? SupplierName,
    string? InvoiceNumber,
    DateOnly? InvoiceDate,
    string? Currency,
    decimal? Total,
    DateTime CreatedAt,
    string? FailureReason,
    bool CanRetry);

/// <summary>How many invoices there are in each status.</summary>
public sealed record StatusCountsDto(int Processing, int NeedsReview, int Approved, int Rejected, int Failed);

public sealed record InvoiceListDto(IReadOnlyList<InvoiceSummaryDto> Items, StatusCountsDto Counts);

public sealed record LineDto(string? Description, decimal? Quantity, decimal? UnitPrice, decimal? Amount);

/// <summary>Everything about one invoice. The first fields are those of the summary.</summary>
public sealed record InvoiceDetailDto(
    Guid Id,
    InvoiceStatus Status,
    InvoiceSource Source,
    string OriginalFileName,
    string? SupplierName,
    string? InvoiceNumber,
    DateOnly? InvoiceDate,
    string? Currency,
    decimal? Total,
    DateTime CreatedAt,
    string? FailureReason,
    bool CanRetry,
    DateOnly? DueDate,
    decimal? Subtotal,
    decimal? Tax,
    IReadOnlyList<LineDto> Lines,
    IReadOnlyList<Problem> Problems,
    bool CanApprove,
    bool NeedsDuplicateConfirmation,
    bool EnteredByHand);
