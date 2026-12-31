using System.ComponentModel.DataAnnotations;
using InvoiceInbox.Api.Data;

namespace InvoiceInbox.Api.Invoices;

/// <summary>An invoice as the list shows it.</summary>
/// <param name="Problems">Empty unless the invoice waits for review.</param>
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
    bool CanRetry,
    IReadOnlyList<Problem> Problems);

/// <summary>How many invoices there are in each status.</summary>
public sealed record StatusCountsDto(int Processing, int NeedsReview, int Approved, int Rejected, int Failed);

/// <summary>The totals of the waiting invoices in one currency, added up.</summary>
public sealed record CurrencyTotalDto(string Currency, decimal Total);

/// <summary>All invoices waiting for review in short, also those the list has no room for.</summary>
/// <param name="WithProblems">How many have a problem that blocks the approval or a warning. A note does not count.</param>
/// <param name="Totals">Sorted by currency. An invoice without a total or a currency is not in them.</param>
/// <param name="FirstId">The invoice to review first: the first of the open list.</param>
public sealed record WaitingDto(int WithProblems, IReadOnlyList<CurrencyTotalDto> Totals, Guid? FirstId);

public sealed record InvoiceListDto(IReadOnlyList<InvoiceSummaryDto> Items, StatusCountsDto Counts, WaitingDto Waiting);

/// <summary>What is said about a field that cannot be accepted. {1} is the limit of the field.</summary>
internal static class FieldMessages
{
    public const string TooLong = "Use at most {1} characters.";
    public const string TooManyLines = "An invoice can have at most {1} lines.";
    public const string Currency = "Use a three-letter currency code.";
    public const string NoVersion = "The version of the invoice is missing.";
}

/// <summary>
/// Refuses a number further from zero than the maximum. Compared as decimals: a double cannot tell the maximum from
/// the numbers just above it.
/// </summary>
public abstract class NumberLimitAttribute(decimal max) : ValidationAttribute("The number is too large.")
{
    public override bool IsValid(object? value) => value is not decimal number || Math.Abs(number) <= max;
}

public sealed class MoneyLimitAttribute() : NumberLimitAttribute(FieldRules.MoneyMax);

public sealed class QuantityLimitAttribute() : NumberLimitAttribute(FieldRules.QuantityMax);

public sealed record LineDto(
    [MaxLength(FieldRules.DescriptionMax, ErrorMessage = FieldMessages.TooLong)] string? Description,
    [QuantityLimit] decimal? Quantity,
    [MoneyLimit] decimal? UnitPrice,
    [MoneyLimit] decimal? Amount);

/// <summary>The fields of an invoice as the person who reviews it saves them, and the version that person has seen.</summary>
public sealed record InvoiceFieldsDto(
    [Required(ErrorMessage = FieldMessages.NoVersion)] uint? Version,
    [MaxLength(FieldRules.SupplierNameMax, ErrorMessage = FieldMessages.TooLong)] string? SupplierName,
    [MaxLength(FieldRules.InvoiceNumberMax, ErrorMessage = FieldMessages.TooLong)] string? InvoiceNumber,
    DateOnly? InvoiceDate,
    DateOnly? DueDate,
    [RegularExpression("^[A-Za-z]{3}$", ErrorMessage = FieldMessages.Currency)] string? Currency,
    [MaxLength(FieldRules.MaxLines, ErrorMessage = FieldMessages.TooManyLines)] List<LineDto?>? Lines,
    [MoneyLimit] decimal? Subtotal,
    [MoneyLimit] decimal? Tax,
    [MoneyLimit] decimal? Total);

/// <summary>Approves the version a person has seen.</summary>
/// <param name="ConfirmDuplicate">The yes to approving a second invoice with the number of an approved one.</param>
public sealed record ApproveRequest(
    [Required(ErrorMessage = FieldMessages.NoVersion)] uint? Version, bool ConfirmDuplicate = false);

/// <summary>Rejects the version a person has seen.</summary>
public sealed record RejectRequest([Required(ErrorMessage = FieldMessages.NoVersion)] uint? Version);

/// <summary>
/// Everything about one invoice. The first fields are those of the summary. A change sends the version back, so that
/// nobody decides on or overwrites what they have not seen.
/// </summary>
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
    bool EnteredByHand,
    uint Version);
