using System.Globalization;

namespace InvoiceInbox.Api.Invoices;

public sealed record Problem(string Code, string? Field, string Message, bool BlocksApproval);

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
        void Require(bool present, string field, string message)
        {
            if (!present)
            {
                problems.Add(new Problem("missingField", field, message, BlocksApproval: true));
            }
        }

        Require(HasText(fields.SupplierName), "supplierName", "Supplier is missing.");
        Require(HasText(fields.InvoiceNumber), "invoiceNumber", "Invoice number is missing.");
        Require(fields.InvoiceDate is not null, "invoiceDate", "Invoice date is missing.");
        Require(HasText(fields.Currency), "currency", "Currency is missing.");
        Require(fields.Total is not null, "total", "Total is missing.");
        Require(fields.Lines.Count > 0, "lines", "Add at least one line.");

        for (var i = 0; i < fields.Lines.Count; i++)
        {
            var line = fields.Lines[i];
            Require(HasText(line.Description), $"lines[{i}].description", $"Line {i + 1}: description is missing.");
            Require(line.Amount is not null, $"lines[{i}].amount", $"Line {i + 1}: amount is missing.");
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
            : TotalsMismatch("subtotal", $"Lines add up to {Money(sum)}, but the subtotal says {Money(subtotal!.Value)}.");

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
            problems.Add(new Problem("taxIncluded", "tax", $"The line amounts already include the tax of {Money(tax)}.", BlocksApproval: false));
            return;
        }

        if (linesProblem is not null)
        {
            problems.Add(linesProblem);
        }

        if (!totalMatches)
        {
            var start = subtotal is null ? "Lines plus tax come to" : "Subtotal plus tax is";
            problems.Add(TotalsMismatch("total", $"{start} {Money(expected)}, but the total says {Money(total)}."));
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
                problems.Add(new Problem(
                    "lineMismatch",
                    $"lines[{i}].amount",
                    $"Line {i + 1}: quantity × unit price is {Money(quantity * unitPrice)}, but the amount says {Money(amount)}.",
                    BlocksApproval: false));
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
                ? "An approved invoice from this supplier already has this number. Approving this one needs a second confirmation."
                : "Another invoice from this supplier already has this number.";
            problems.Add(new Problem("duplicateInvoice", "invoiceNumber", message, BlocksApproval: false));
        }

        if (!context.SupplierKnown)
        {
            problems.Add(new Problem("unknownSupplier", "supplierName", "New supplier: no approved invoice from it yet.", BlocksApproval: false));
        }
    }

    private static Problem TotalsMismatch(string field, string message) =>
        new("totalsMismatch", field, message, BlocksApproval: true);

    private static bool HasText(string? value) => !string.IsNullOrWhiteSpace(value);

    private static bool Matches(decimal a, decimal b) => Math.Abs(a - b) <= Tolerance;

    private static string Money(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);
}
