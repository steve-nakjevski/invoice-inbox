using System.Buffers;
using System.Globalization;
using System.Text;
using InvoiceInbox.Api.Data;

namespace InvoiceInbox.Api.Invoices;

/// <summary>Writes invoices as a CSV file for a spreadsheet.</summary>
public static class Csv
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
    /// A text as one cell. A leading apostrophe keeps a spreadsheet from running the text as a formula.
    /// </summary>
    public static string Cell(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return "";
        }

        var text = value[0] is '=' or '+' or '-' or '@' or '\t' or '\r' ? "'" + value : value;
        return text.AsSpan().ContainsAny(NeedsQuotes)
            ? "\"" + text.Replace("\"", "\"\"", StringComparison.Ordinal) + "\""
            : text;
    }

    private static string? Date(DateOnly? date) => date?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string? Number(decimal? number) => number?.ToString("0.00", CultureInfo.InvariantCulture);
}
