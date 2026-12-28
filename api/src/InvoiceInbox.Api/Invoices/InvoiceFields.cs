using System.Globalization;
using System.Text;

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

/// <summary>What an invoice field may hold. A value that does not fit becomes null.</summary>
public static class FieldRules
{
    public const int SupplierNameMax = 200;
    public const int InvoiceNumberMax = 100;
    public const int DescriptionMax = 500;
    public const int MaxLines = 200;
    public const decimal MoneyMax = 999_999_999.99m;
    public const decimal QuantityMax = 999_999.9999m;

    public static readonly DateOnly DateMin = new(2000, 1, 1);
    public static readonly DateOnly DateMax = new(2100, 12, 31);

    /// <summary>The text on one line without invisible characters. Null when nothing is left or it is too long.</summary>
    public static string? CleanText(string? value, int max)
    {
        var text = Tidy(value);
        return text?.Length <= max ? text : null;
    }

    /// <summary>Three letters from A to Z, in upper case.</summary>
    public static string? CleanCurrency(string? value)
    {
        // The letters are checked first: upper-casing turns some other letters into ones from A to Z.
        var code = value?.Trim();
        return code is { Length: 3 } && code.All(char.IsAsciiLetter) ? code.ToUpperInvariant() : null;
    }

    public static decimal? CleanMoney(decimal? value) => CleanNumber(value, MoneyMax, places: 2);

    public static decimal? CleanUnitPrice(decimal? value) => CleanNumber(value, MoneyMax, places: 4);

    public static decimal? CleanQuantity(decimal? value) => CleanNumber(value, QuantityMax, places: 4);

    public static DateOnly? CleanDate(string? value) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
        && InRange(date)
            ? date
            : null;

    public static bool InRange(DateOnly date) => date >= DateMin && date <= DateMax;

    /// <summary>
    /// Turns each run of white space into one space, drops invisible characters and trims. Null when nothing is left.
    /// </summary>
    internal static string? Tidy(string? value)
    {
        var text = new StringBuilder();
        var space = false;
        foreach (var rune in (value ?? "").EnumerateRunes())
        {
            if (Rune.IsWhiteSpace(rune))
            {
                space = text.Length > 0;
            }
            else if (!IsInvisible(rune))
            {
                if (space)
                {
                    text.Append(' ');
                    space = false;
                }

                text.Append(rune.ToString());
            }
        }

        return text.Length == 0 ? null : text.ToString();
    }

    // Control and format characters, such as NUL or the mark that turns the reading direction around.
    internal static bool IsInvisible(Rune rune) =>
        Rune.GetUnicodeCategory(rune) is UnicodeCategory.Control or UnicodeCategory.Format;

    private static decimal? CleanNumber(decimal? value, decimal max, int places) =>
        value is { } number && number >= -max && number <= max
            ? Math.Round(number, places, MidpointRounding.AwayFromZero)
            : null;
}
