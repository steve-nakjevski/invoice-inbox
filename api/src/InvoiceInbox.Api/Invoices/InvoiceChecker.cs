using System.Globalization;
using System.Text.Json.Serialization;

namespace InvoiceInbox.Api.Invoices;

/// <summary>How much a problem matters, the most serious first. Only a blocking one stops the approval.</summary>
public enum ProblemLevel { Blocking, Warning, Note }

/// <summary>The two amounts that should be the same, rounded to cents, and how far apart they are.</summary>
/// <param name="Expected">What the other amounts of the invoice add up to.</param>
/// <param name="Stated">What the invoice says.</param>
public sealed record ProblemSum(decimal Expected, decimal Stated, decimal Difference);

/// <param name="Sum">Set only when two amounts do not match.</param>
public sealed record Problem(
    string Code, string? Field, ProblemLevel Level, string Title, string Message, ProblemSum? Sum = null)
{
    [JsonIgnore]
    public bool BlocksApproval => Level == ProblemLevel.Blocking;
}

/// <summary>What the checks need to know about other invoices. DuplicateOfApproved implies DuplicateExists.</summary>
public sealed record CheckContext(bool SupplierKnown, bool DuplicateExists, bool DuplicateOfApproved);

public static class InvoiceChecker
{
    private const decimal Tolerance = 0.01m;

    public static IReadOnlyList<Problem> Check(InvoiceFields fields, CheckContext context)
    {
        var problems = new List<Problem>();
        CheckRequired(fields, problems);
        CheckTotals(fields, problems);
        CheckLineProducts(fields, problems);
        CheckSupplier(fields, context, problems);
        return problems;
    }

    private static void CheckRequired(InvoiceFields fields, List<Problem> problems)
    {
        void Require(bool present, string field, string title, string message)
        {
            if (!present)
            {
                problems.Add(new Problem("missingField", field, ProblemLevel.Blocking, title, message));
            }
        }

        Require(HasText(fields.SupplierName), "supplierName", "Supplier is missing", "Type in the supplier shown on the PDF.");
        Require(HasText(fields.InvoiceNumber), "invoiceNumber", "Invoice number is missing", "Type in the number shown on the PDF.");
        Require(fields.InvoiceDate is not null, "invoiceDate", "Invoice date is missing", "Type in the date shown on the PDF.");
        Require(HasText(fields.Currency), "currency", "Currency is missing", "Type in the currency shown on the PDF.");
        Require(fields.Total is not null, "total", "Total is missing", "Type in the total shown on the PDF.");
        Require(fields.Lines.Count > 0, "lines", "Lines are missing", "Add at least one line.");

        for (var i = 0; i < fields.Lines.Count; i++)
        {
            var line = fields.Lines[i];
            Require(
                HasText(line.Description),
                $"lines[{i}].description",
                $"Line {i + 1}: description is missing",
                "Type in the description shown on the PDF.");
            Require(
                line.Amount is not null,
                $"lines[{i}].amount",
                $"Line {i + 1}: amount is missing",
                "Type in the amount shown on the PDF.");
        }
    }

    // The line amounts may be prices without tax (the usual way) or prices that already include it.
    private static void CheckTotals(InvoiceFields fields, List<Problem> problems)
    {
        // Without every line amount there is no sum to compare with.
        if (fields.Lines.Count == 0 || fields.Lines.Any(line => line.Amount is null))
        {
            return;
        }

        var sum = fields.Lines.Sum(line => line.Amount!.Value);
        var subtotal = fields.Subtotal;
        var linesMatchSubtotal = subtotal is null || Matches(sum, subtotal.Value);
        var linesProblem = linesMatchSubtotal
            ? null
            : Mismatch(
                "totalsMismatch", "subtotal", ProblemLevel.Blocking, "Subtotal doesn't add up",
                "Lines add up to", sum, "subtotal", subtotal!.Value);

        if (fields.Total is not { } total)
        {
            if (linesProblem is not null)
            {
                problems.Add(linesProblem);
            }

            return;
        }

        var expected = (subtotal ?? sum) + (fields.Tax ?? 0);
        var totalMatches = Matches(expected, total);
        if (linesMatchSubtotal && totalMatches)
        {
            return;
        }

        if (fields.Tax is { } tax && tax != 0
            && Matches(sum, total)
            && (subtotal is null || Matches(subtotal.Value + tax, total)))
        {
            problems.Add(new Problem(
                "taxIncluded", "tax", ProblemLevel.Note, "Prices include tax",
                $"The line amounts already include the tax of {Money(tax)}."));
            return;
        }

        if (linesProblem is not null)
        {
            problems.Add(linesProblem);
        }

        if (!totalMatches)
        {
            var start = subtotal is null ? "Lines plus tax come to" : "Subtotal plus tax is";
            problems.Add(Mismatch(
                "totalsMismatch", "total", ProblemLevel.Blocking, "Total doesn't add up", start, expected, "total", total));
        }
    }

    private static void CheckLineProducts(InvoiceFields fields, List<Problem> problems)
    {
        for (var i = 0; i < fields.Lines.Count; i++)
        {
            var line = fields.Lines[i];
            if (line is { Quantity: { } quantity, UnitPrice: { } unitPrice, Amount: { } amount }
                && !Matches(quantity * unitPrice, amount))
            {
                problems.Add(Mismatch(
                    "lineMismatch", $"lines[{i}].amount", ProblemLevel.Warning, $"Line {i + 1} doesn't add up",
                    "Quantity × unit price is", quantity * unitPrice, "amount", amount));
            }
        }
    }

    private static void CheckSupplier(InvoiceFields fields, CheckContext context, List<Problem> problems)
    {
        if (!HasText(fields.SupplierName))
        {
            return;
        }

        if (context.DuplicateExists && HasText(fields.InvoiceNumber))
        {
            var message = context.DuplicateOfApproved
                ? "An approved invoice from this supplier already has this number."
                : "Another invoice from this supplier already has this number.";
            problems.Add(new Problem(
                "duplicateInvoice", "invoiceNumber", ProblemLevel.Warning, "Possible duplicate", message));
        }

        if (!context.SupplierKnown)
        {
            problems.Add(new Problem(
                "unknownSupplier", "supplierName", ProblemLevel.Note, "New supplier", "No approved invoice from it yet."));
        }
    }

    /// <param name="start">How the message starts, up to the expected amount.</param>
    /// <param name="statedBy">The name of the amount on the invoice that says something else.</param>
    private static Problem Mismatch(
        string code, string field, ProblemLevel level, string title, string start, decimal expected, string statedBy, decimal stated)
    {
        // The difference is that of the amounts as they are shown.
        expected = ToCents(expected);
        stated = ToCents(stated);
        return new Problem(
            code,
            field,
            level,
            title,
            $"{start} {Money(expected)}, but the {statedBy} says {Money(stated)}.",
            new ProblemSum(expected, stated, Math.Abs(expected - stated)));
    }

    private static bool HasText(string? value) => !string.IsNullOrWhiteSpace(value);

    private static bool Matches(decimal a, decimal b) => Math.Abs(a - b) <= Tolerance;

    private static decimal ToCents(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    private static string Money(decimal value) => value.ToString("#,##0.00", CultureInfo.InvariantCulture);
}
