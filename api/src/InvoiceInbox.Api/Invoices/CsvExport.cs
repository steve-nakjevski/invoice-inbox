using System.Buffers;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using InvoiceInbox.Api.Data;

namespace InvoiceInbox.Api.Invoices;

/// <summary>Writes invoices as a CSV file for a spreadsheet.</summary>
public static partial class Csv
{
    private const string Header = "Supplier,Invoice number,Invoice date,Due date,Currency,Subtotal,Tax,Total,Approved at";
    private const string RowEnd = "\r\n";

    private static readonly SearchValues<char> NeedsQuotes = SearchValues.Create(",\"\r\n");

    /// <summary>The whole file: UTF-8 with a byte order mark, the header and one row per invoice, in the order given.</summary>
    /// <param name="approved">Approved invoices. Their lines are not written.</param>
    public static byte[] Export(IEnumerable<Invoice> approved)
    {
        var text = new StringBuilder(Header).Append(RowEnd);
        foreach (var invoice in approved)
        {
            // Text goes through Cell. Numbers and dates are written here, so a negative amount stays a number.
            text.AppendJoin(
                    ',',
                    Cell(invoice.SupplierName),
                    Cell(invoice.InvoiceNumber),
                    Date(invoice.InvoiceDate),
                    Date(invoice.DueDate),
                    Cell(invoice.Currency),
                    Number(invoice.Subtotal),
                    Number(invoice.Tax),
                    Number(invoice.Total),
                    invoice.DecidedAt?.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture))
                .Append(RowEnd);
        }

        // The mark tells a spreadsheet that the file is UTF-8. GetBytes does not write it.
        return [.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes(text.ToString())];
    }

    /// <summary>
    /// A text as one cell. An apostrophe keeps a spreadsheet from running the text as a formula. It goes before a
    /// formula character at the start, and also before one that follows a semicolon, a tab or a line break: some
    /// spreadsheets split the file there (usual where the decimal sign is a comma), and the rest of the text would
    /// start a cell of its own. A quote before the formula character is no protection: it can be read as quoting
    /// that cell.
    /// </summary>
    public static string Cell(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return "";
        }

        var text = FormulaStart().Replace(value, "'");
        return text.AsSpan().ContainsAny(NeedsQuotes)
            ? "\"" + text.Replace("\"", "\"\"", StringComparison.Ordinal) + "\""
            : text;
    }

    // The places for an apostrophe: before a tab or carriage return that starts the value, and before = + - @ or a
    // full-width form of them that comes first in the value or after ; tab or a line break, spaces and quotes aside.
    [GeneratedRegex(@"^(?=[\t\r])|(?<=(^|[;\t\r\n])[ ""]*)(?=[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])")]
    private static partial Regex FormulaStart();

    private static string? Date(DateOnly? date) => date?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string? Number(decimal? number) => number?.ToString("0.00", CultureInfo.InvariantCulture);
}
