using System.ComponentModel.DataAnnotations;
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

public sealed record LineDto(
    [MaxLength(FieldRules.DescriptionMax)] string? Description,
    [Range(-(double)FieldRules.QuantityMax, (double)FieldRules.QuantityMax)] decimal? Quantity,
    [Range(-(double)FieldRules.MoneyMax, (double)FieldRules.MoneyMax)] decimal? UnitPrice,
    [Range(-(double)FieldRules.MoneyMax, (double)FieldRules.MoneyMax)] decimal? Amount);

/// <summary>The fields of an invoice as the person who reviews it saves them.</summary>
public sealed record InvoiceFieldsDto(
    [MaxLength(FieldRules.SupplierNameMax)] string? SupplierName,
    [MaxLength(FieldRules.InvoiceNumberMax)] string? InvoiceNumber,
    DateOnly? InvoiceDate,
    DateOnly? DueDate,
    [RegularExpression("^[A-Za-z]{3}$")] string? Currency,
    [MaxLength(FieldRules.MaxLines)] List<LineDto?>? Lines,
    [Range(-(double)FieldRules.MoneyMax, (double)FieldRules.MoneyMax)] decimal? Subtotal,
    [Range(-(double)FieldRules.MoneyMax, (double)FieldRules.MoneyMax)] decimal? Tax,
    [Range(-(double)FieldRules.MoneyMax, (double)FieldRules.MoneyMax)] decimal? Total);

/// <summary>The yes to approving a second invoice with the number of an approved one.</summary>
public sealed record ApproveRequest(bool ConfirmDuplicate = false);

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
