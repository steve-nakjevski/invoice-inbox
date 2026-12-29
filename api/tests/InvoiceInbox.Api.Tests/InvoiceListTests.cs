using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

public class InvoiceListTests(ApiFactory factory)
{
    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task List_ReturnsOnlyTheAskedStatus_NewestFirst_AndCountsForAll()
    {
        using var client = await SignedInAfterResetAsync();
        var older = await SeedAsync(Invoice(InvoiceStatus.NeedsReview));
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        var newer = await SeedAsync(Invoice(InvoiceStatus.NeedsReview));
        var approved = await SeedAsync(Invoice(InvoiceStatus.Approved));
        await SeedAsync(Invoice(InvoiceStatus.Processing));
        await SeedAsync(Invoice(InvoiceStatus.Failed));

        var byDefault = await ListAsync(client, "/api/invoices");
        var asked = await ListAsync(client, "/api/invoices?status=needsReview");
        var otherCase = await ListAsync(client, "/api/invoices?status=NEEDSREVIEW");
        var approvedOnly = await ListAsync(client, "/api/invoices?status=approved");

        Guid[] expected = [newer.Id, older.Id];
        Assert.Equal(expected, byDefault.Items.Select(i => i.Id));
        Assert.Equal(expected, asked.Items.Select(i => i.Id));
        Assert.Equal(expected, otherCase.Items.Select(i => i.Id));
        Assert.Equal(approved.Id, Assert.Single(approvedOnly.Items).Id);
        Assert.Equal(new StatusCountsDto(Processing: 1, NeedsReview: 2, Approved: 1, Rejected: 0, Failed: 1), byDefault.Counts);
        Assert.Equal(byDefault.Counts, approvedOnly.Counts);
    }

    [Fact]
    public async Task List_ReturnsAtMost200_TheNewestOnes()
    {
        using var client = await SignedInAfterResetAsync();
        var oldest = await SeedAsync(Invoice(InvoiceStatus.NeedsReview));
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await SeedAsync([.. Enumerable.Range(0, 200).Select(_ => Invoice(InvoiceStatus.NeedsReview))]);

        var list = await ListAsync(client, "/api/invoices");

        Assert.Equal(200, list.Items.Count);
        Assert.DoesNotContain(list.Items, i => i.Id == oldest.Id);
        Assert.Equal(201, list.Counts.NeedsReview);
    }

    [Fact]
    public async Task List_InvoicesFromTheSameMoment_AreOrderedById()
    {
        using var client = await SignedInAfterResetAsync();
        var first = Invoice(InvoiceStatus.NeedsReview);
        // Stored one by one, from the highest id to the lowest, so that the order they were written in is not the order expected.
        for (var n = 4; n >= 1; n--)
        {
            var invoice = Invoice(InvoiceStatus.NeedsReview);
            invoice.Id = new Guid(n, 0, 0, new byte[8]);
            invoice.CreatedAt = first.CreatedAt;
            await SeedAsync(invoice);
        }

        var list = await ListAsync(client, "/api/invoices");

        Assert.Equal(Enumerable.Range(1, 4).Select(n => new Guid(n, 0, 0, new byte[8])), list.Items.Select(i => i.Id));
    }

    [Theory]
    [InlineData("bogus")]
    [InlineData("7")]
    [InlineData("")]
    [InlineData("approved&status=failed")]
    public async Task List_WithAnUnknownStatus_Returns400(string status)
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await client.GetAsync($"/api/invoices?status={status}", Cancellation);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Detail_OfAnUnknownId_Returns404()
    {
        using var client = await SignedInAfterResetAsync();

        using var detail = await client.GetAsync($"/api/invoices/{Guid.NewGuid()}", Cancellation);
        using var file = await client.GetAsync($"/api/invoices/{Guid.NewGuid()}/file", Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, detail.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, file.StatusCode);
    }

    [Fact]
    public async Task Detail_OfAProcessingInvoice_HasNoProblems_AndCannotBeApproved()
    {
        using var client = await SignedInAfterResetAsync();
        var invoice = await SeedAsync(Invoice(InvoiceStatus.Processing));

        var detail = await DetailAsync(client, invoice.Id);

        Assert.Empty(detail.Problems);
        Assert.False(detail.CanApprove);
        Assert.False(detail.NeedsDuplicateConfirmation);
        Assert.False(detail.CanRetry);
    }

    [Fact]
    public async Task Detail_OfAnInvoiceToReview_HasItsFields_ItsLinesInOrder_AndItsProblems()
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(Invoice(InvoiceStatus.Approved, "Acme Ltd", "A-1"));
        var seeded = Complete(Invoice(InvoiceStatus.NeedsReview, "Acme Ltd", "A-1"));
        var invoice = await SeedAsync(seeded);

        var detail = await DetailAsync(client, invoice.Id);
        var json = await client.GetFromJsonAsync<JsonElement>($"/api/invoices/{invoice.Id}", Cancellation);

        Assert.Equal("Acme Ltd", detail.SupplierName);
        Assert.Equal(new DateOnly(2026, 12, 1), detail.InvoiceDate);
        Assert.Equal(new DateOnly(2026, 12, 31), detail.DueDate);
        Assert.Equal(30m, detail.Total);
        Assert.Equal(["First", "Second"], detail.Lines.Select(l => l.Description));
        Assert.Equal("duplicateInvoice", Assert.Single(detail.Problems).Code);
        Assert.True(detail.CanApprove);
        Assert.True(detail.NeedsDuplicateConfirmation);
        Assert.False(detail.EnteredByHand);
        Assert.Equal("needsReview", json.GetProperty("status").GetString());
        Assert.Equal("upload", json.GetProperty("source").GetString());
        Assert.Equal("2026-12-01", json.GetProperty("invoiceDate").GetString());
    }

    [Fact]
    public async Task Detail_WithAMissingField_CannotBeApproved()
    {
        using var client = await SignedInAfterResetAsync();
        var invoice = await SeedAsync(Invoice(InvoiceStatus.NeedsReview, "Acme Ltd", "A-1"));

        var detail = await DetailAsync(client, invoice.Id);

        Assert.Contains(detail.Problems, p => p is { Code: "missingField", Field: "total" });
        Assert.False(detail.CanApprove);
        Assert.False(detail.NeedsDuplicateConfirmation);
    }

    [Fact]
    public async Task CanRetry_IsSetForFailedInvoices_AndForOnesProcessingTooLong()
    {
        using var client = await SignedInAfterResetAsync();
        var processing = await SeedAsync(Invoice(InvoiceStatus.Processing));
        var failed = await SeedAsync(Invoice(InvoiceStatus.Failed));

        Assert.False((await DetailAsync(client, processing.Id)).CanRetry);
        Assert.True((await DetailAsync(client, failed.Id)).CanRetry);
        factory.Clock.Advance(TimeSpan.FromMinutes(6));
        Assert.True((await DetailAsync(client, processing.Id)).CanRetry);
        Assert.True(Assert.Single((await ListAsync(client, "/api/invoices?status=processing")).Items).CanRetry);
    }

    [Fact]
    public async Task Context_IgnoresTheInvoiceItself_AndRejectedAndFailedOnes()
    {
        await factory.ResetAsync();
        var invoice = await SeedAsync(Invoice(InvoiceStatus.Approved, "Acme Ltd", "A-1"));
        await SeedAsync(
            Invoice(InvoiceStatus.Rejected, "Acme Ltd", "A-1"),
            Invoice(InvoiceStatus.Failed, "Acme Ltd", "A-1"),
            Invoice(InvoiceStatus.Approved, "Other Supplies", "A-1"));

        Assert.Equal(new CheckContext(false, false, false), await ContextAsync(invoice));

        await SeedAsync(Invoice(InvoiceStatus.Processing, " acme  ltd ", "a-1"));
        Assert.Equal(new CheckContext(false, true, false), await ContextAsync(invoice));

        await SeedAsync(Invoice(InvoiceStatus.Approved, "Acme Ltd", "A-2"));
        Assert.Equal(new CheckContext(true, true, false), await ContextAsync(invoice));

        await SeedAsync(Invoice(InvoiceStatus.Approved, "Acme Ltd", "A-1"));
        Assert.Equal(new CheckContext(true, true, true), await ContextAsync(invoice));
    }

    [Fact]
    public async Task Context_WithNoSupplierOrNumber_IsNeverADuplicate()
    {
        await factory.ResetAsync();
        await SeedAsync(
            Invoice(InvoiceStatus.Approved),
            Invoice(InvoiceStatus.Approved, "Acme Ltd"),
            Invoice(InvoiceStatus.Approved, number: "A-1"));

        Assert.Equal(new CheckContext(false, false, false), await ContextAsync(Invoice(InvoiceStatus.NeedsReview)));
        Assert.Equal(new CheckContext(true, false, false), await ContextAsync(Invoice(InvoiceStatus.NeedsReview, "Acme Ltd")));
        Assert.Equal(new CheckContext(false, false, false), await ContextAsync(Invoice(InvoiceStatus.NeedsReview, number: "A-1")));
    }

    [Fact]
    public async Task Invoice_SavedFromAStaleCopy_ThrowsAConcurrencyError()
    {
        await factory.ResetAsync();
        var seeded = await SeedAsync(Invoice(InvoiceStatus.NeedsReview));
        await using var first = factory.Services.CreateAsyncScope();
        await using var second = factory.Services.CreateAsyncScope();
        var firstDb = first.ServiceProvider.GetRequiredService<AppDbContext>();
        var secondDb = second.ServiceProvider.GetRequiredService<AppDbContext>();
        var firstCopy = await firstDb.Invoices.SingleAsync(i => i.Id == seeded.Id, Cancellation);
        var secondCopy = await secondDb.Invoices.SingleAsync(i => i.Id == seeded.Id, Cancellation);

        firstCopy.Status = InvoiceStatus.Approved;
        await firstDb.SaveChangesAsync(Cancellation);
        secondCopy.Status = InvoiceStatus.Rejected;

        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => secondDb.SaveChangesAsync(Cancellation));
    }

    /// <summary>An invoice as of the current test time. It is not saved yet.</summary>
    private Invoice Invoice(InvoiceStatus status, string? supplier = null, string? number = null)
    {
        var now = factory.Clock.GetUtcNow().UtcDateTime;
        return new Invoice
        {
            Status = status,
            Source = InvoiceSource.Upload,
            OriginalFileName = "invoice.pdf",
            StoredFileName = Guid.NewGuid().ToString("N"),
            SupplierName = supplier,
            SupplierKey = Keys.Normalize(supplier),
            InvoiceNumber = number,
            InvoiceNumberKey = Keys.Normalize(number),
            CreatedAt = now,
            ProcessingStartedAt = now,
            UpdatedAt = now,
        };
    }

    /// <summary>Adds everything an invoice needs to pass the checks, with the lines out of order.</summary>
    private static Invoice Complete(Invoice invoice)
    {
        invoice.InvoiceDate = new DateOnly(2026, 12, 1);
        invoice.DueDate = new DateOnly(2026, 12, 31);
        invoice.Currency = "EUR";
        invoice.Total = 30m;
        invoice.Lines.Add(new InvoiceLine { Position = 1, Description = "Second", Amount = 20m });
        invoice.Lines.Add(new InvoiceLine { Position = 0, Description = "First", Amount = 10m });
        return invoice;
    }

    private async Task<Invoice> SeedAsync(Invoice invoice)
    {
        await SeedAsync([invoice]);
        return invoice;
    }

    private async Task SeedAsync(params Invoice[] invoices)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Invoices.AddRange(invoices);
        await db.SaveChangesAsync(Cancellation);
    }

    private async Task<CheckContext> ContextAsync(Invoice invoice)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<InvoiceService>().ContextForAsync(invoice, Cancellation);
    }

    private async Task<HttpClient> SignedInAfterResetAsync()
    {
        await factory.ResetAsync();
        return await factory.SignedInClientAsync();
    }

    private static async Task<InvoiceListDto> ListAsync(HttpClient client, string path) =>
        (await client.GetFromJsonAsync<InvoiceListDto>(path, ApiFactory.Json, Cancellation))!;

    private static async Task<InvoiceDetailDto> DetailAsync(HttpClient client, Guid id) =>
        (await client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{id}", ApiFactory.Json, Cancellation))!;
}
