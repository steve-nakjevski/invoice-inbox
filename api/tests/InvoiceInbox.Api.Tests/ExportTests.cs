using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

public class ExportTests(ApiFactory factory)
{
    private const string Header =
        "Supplier,Invoice number,Invoice date,Due date,Currency,Subtotal,Tax,Total,Approved at\r\n";

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Export_ContainsOnlyApprovedInvoices_OneRowEach_UnderTheExactHeader()
    {
        using var client = await SignedInAfterResetAsync();
        // Neither the order they were made in nor that of their numbers is the order expected.
        var later = await NewApprovedAsync(client, fields => fields["invoiceNumber"] = "BH-1");
        var earlier = await NewApprovedAsync(client, fields => fields["invoiceNumber"] = "BH-2");
        await SetDecidedAtAsync(later, new DateTime(2026, 12, 3, 8, 0, 0, DateTimeKind.Utc));
        await SetDecidedAtAsync(earlier, new DateTime(2026, 12, 2, 8, 0, 0, DateTimeKind.Utc));
        await factory.NewInReviewAsync();
        await factory.NewProcessingAsync();
        var rejected = await factory.NewInReviewAsync();
        using var rejection = await client.PostAsync($"/api/invoices/{rejected}/reject", null, Cancellation);
        Assert.Equal(HttpStatusCode.OK, rejection.StatusCode);

        using var response = await client.GetAsync("/api/invoices/export.csv", Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/csv; charset=utf-8", response.Content.Headers.ContentType?.ToString());
        Assert.Equal("attachment", response.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal("approved-invoices.csv", response.Content.Headers.ContentDisposition?.FileName);
        Assert.Equal(new CacheControlHeaderValue { Private = true, NoStore = true }, response.Headers.CacheControl);
        var bytes = await response.Content.ReadAsByteArrayAsync(Cancellation);
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[..3]);
        Assert.Equal(
            Header
            + "Blue Harbor Supplies,BH-2,2026-12-01,2026-12-31,EUR,260.00,49.40,309.40,2026-12-02 08:00\r\n"
            + "Blue Harbor Supplies,BH-1,2026-12-01,2026-12-31,EUR,260.00,49.40,309.40,2026-12-03 08:00\r\n",
            Encoding.UTF8.GetString(bytes[3..]));
    }

    [Fact]
    public async Task Export_WithNothingApproved_ReturnsOnlyTheHeader()
    {
        using var client = await SignedInAfterResetAsync();
        await factory.NewInReviewAsync();

        Assert.Equal(Header, await ExportAsync(client));
    }

    [Fact]
    public async Task Export_ValueStartingWithEquals_IsPrefixedWithApostrophe()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client, file: "embedded-instruction.json");

        var csv = await ExportAsync(client);

        Assert.StartsWith(
            Header + "\"'=HYPERLINK(\"\"http://x.example\"\",\"\"Pay here\"\")\",EI-7,", csv, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Export_SupplierWithCommaAndQuote_IsQuotedCorrectly()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client, fields => fields["supplierName"] = "Kestrel & Finch, \"Print\" Co.");

        var csv = await ExportAsync(client);

        Assert.StartsWith(
            Header + "\"Kestrel & Finch, \"\"Print\"\" Co.\",BH-1001,", csv, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Export_InvoiceNumberThatLooksLikeANegativeNumber_IsPrefixed()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client, fields => fields["invoiceNumber"] = "-1");

        var csv = await ExportAsync(client);

        Assert.StartsWith(Header + "Blue Harbor Supplies,'-1,", csv, StringComparison.Ordinal);
    }

    [Fact]
    public void Export_NegativeTotal_IsWrittenAsANumber_NotPrefixed()
    {
        var invoice = Approved();
        invoice.Subtotal = -100m;
        invoice.Tax = -19m;
        invoice.Total = -119m;

        Assert.Contains(",-100.00,-19.00,-119.00,", Text(Csv.Export([invoice])), StringComparison.Ordinal);
    }

    [Fact]
    public void Export_UsesDotDecimals_EvenUnderAGermanCulture()
    {
        var before = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            var invoice = Approved();
            invoice.Total = 1250.5m;

            Assert.Equal(
                Header + "Blue Harbor Supplies,BH-1001,2026-12-01,2026-12-31,EUR,1000.00,250.50,1250.50,2026-12-05 09:07\r\n",
                Text(Csv.Export([invoice])));
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    [Fact]
    public void Export_EmptyFields_AreEmptyCells()
    {
        var invoice = new Invoice { DecidedAt = new DateTime(2026, 12, 5, 9, 7, 0, DateTimeKind.Utc) };

        Assert.Equal(Header + ",,,,,,,,2026-12-05 09:07\r\n", Text(Csv.Export([invoice])));
    }

    [Fact]
    public async Task Export_ApprovedAt_IsUtc_InTheStatedFormat()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewApprovedAsync(client);
        // Late in the day, so that a time moved to a local zone ahead of UTC would also change the date.
        await SetDecidedAtAsync(id, new DateTime(2026, 12, 31, 23, 59, 59, DateTimeKind.Utc));

        var csv = await ExportAsync(client);

        Assert.EndsWith(",309.40,2026-12-31 23:59\r\n", csv, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Export_InvoicesApprovedAtTheSameMoment_AreOrderedById()
    {
        using var client = await SignedInAfterResetAsync();
        // Stored from the highest id to the lowest, so that the order they were written in is not the order expected.
        for (var n = 4; n >= 1; n--)
        {
            await using var scope = factory.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var invoice = Approved();
            invoice.Id = new Guid(n, 0, 0, new byte[8]);
            invoice.Status = InvoiceStatus.Approved;
            invoice.InvoiceNumber = string.Create(CultureInfo.InvariantCulture, $"BH-{n}");
            db.Invoices.Add(invoice);
            // One save for each: a shared save may put the rows in the order of their ids.
            await db.SaveChangesAsync(Cancellation);
        }

        var rows = (await ExportAsync(client)).Split("\r\n", StringSplitOptions.RemoveEmptyEntries).Skip(1);

        Assert.Equal(["BH-1", "BH-2", "BH-3", "BH-4"], rows.Select(row => row.Split(',')[1]));
    }

    [Theory]
    [InlineData(null, "")]
    [InlineData("", "")]
    [InlineData("Blue Harbor Supplies", "Blue Harbor Supplies")]
    [InlineData("a-b=c@d+e", "a-b=c@d+e")]
    [InlineData("=1+1", "'=1+1")]
    [InlineData("+5", "'+5")]
    [InlineData("-5", "'-5")]
    [InlineData("@x", "'@x")]
    [InlineData("\tx", "'\tx")]
    [InlineData("\rx", "\"'\rx\"")]
    [InlineData("a,b", "\"a,b\"")]
    [InlineData("say \"yes\"", "\"say \"\"yes\"\"\"")]
    [InlineData("a\nb", "\"a\nb\"")]
    [InlineData("a\r\nb", "\"a\r\nb\"")]
    [InlineData("=a,b", "\"'=a,b\"")]
    [InlineData("Acme;=1+1", "Acme;'=1+1")]
    [InlineData("Acme; =1+1", "Acme; '=1+1")]
    [InlineData("=1;+2; -3;@x", "'=1;'+2; '-3;'@x")]
    [InlineData("Acme\t=1+1", "Acme\t'=1+1")]
    [InlineData("Acme\n=1+1", "\"Acme\n'=1+1\"")]
    [InlineData("Acme\r\n @x", "\"Acme\r\n '@x\"")]
    [InlineData("\t=1", "'\t'=1")]
    [InlineData("\uFF1D1+1", "'\uFF1D1+1")]
    [InlineData("\uFF0B1", "'\uFF0B1")]
    [InlineData("\uFF0D1", "'\uFF0D1")]
    [InlineData("\uFF20x", "'\uFF20x")]
    [InlineData("Acme;\uFF1D1", "Acme;'\uFF1D1")]
    [InlineData("Acme;\"=1+1\"", "\"Acme;\"\"'=1+1\"\"\"")]
    [InlineData("Acme; \" =1+1", "\"Acme; \"\" '=1+1\"")]
    [InlineData("Acme; \"Sons\"", "\"Acme; \"\"Sons\"\"\"")]
    [InlineData("A-B", "A-B")]
    [InlineData("a+b@example.com", "a+b@example.com")]
    [InlineData("Acme; Sons", "Acme; Sons")]
    public void Cell(string? value, string expected) => Assert.Equal(expected, Csv.Cell(value));

    private static Invoice Approved() => new()
    {
        SupplierName = "Blue Harbor Supplies",
        InvoiceNumber = "BH-1001",
        InvoiceDate = new DateOnly(2026, 12, 1),
        DueDate = new DateOnly(2026, 12, 31),
        Currency = "EUR",
        Subtotal = 1000m,
        Tax = 250.5m,
        Total = 1250.5m,
        DecidedAt = new DateTime(2026, 12, 5, 9, 7, 0, DateTimeKind.Utc),
    };

    // Without the byte order mark.
    private static string Text(byte[] file) => Encoding.UTF8.GetString(file[3..]);

    private static async Task<string> ExportAsync(HttpClient client) =>
        Text(await client.GetByteArrayAsync("/api/invoices/export.csv", Cancellation));

    private async Task<HttpClient> SignedInAfterResetAsync()
    {
        await factory.ResetAsync();
        return await factory.SignedInClientAsync();
    }

    private async Task<Guid> NewApprovedAsync(
        HttpClient client, Action<System.Text.Json.Nodes.JsonObject>? edit = null, string file = "clean.json")
    {
        var id = await factory.NewInReviewAsync(file, edit);
        using var response = await client.PostAsync($"/api/invoices/{id}/approve", null, Cancellation);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return id;
    }

    private async Task SetDecidedAtAsync(Guid id, DateTime decidedAt)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<AppDbContext>().Invoices
            .Where(i => i.Id == id)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.DecidedAt, decidedAt), Cancellation);
    }
}
