using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

public class InvoiceListTests(ApiFactory factory)
{
    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task List_OfEachView_HasOnlyItsInvoices_NewestFirst_AndCountsForAll()
    {
        using var client = await SignedInAfterResetAsync();
        Dictionary<InvoiceStatus, Guid[]> ids = [];
        foreach (var status in Enum.GetValues<InvoiceStatus>())
        {
            var older = await SeedAsync(Invoice(status));
            factory.Clock.Advance(TimeSpan.FromMinutes(1));
            var newer = await SeedAsync(Invoice(status));
            factory.Clock.Advance(TimeSpan.FromMinutes(1));
            ids[status] = [newer.Id, older.Id];
        }

        await SeedAsync(Invoice(InvoiceStatus.Rejected));

        var byDefault = await ListAsync(client, "/api/invoices");
        var open = await ListAsync(client, "/api/invoices?status=open");
        var otherCase = await ListAsync(client, "/api/invoices?status=OPEN");
        var approved = await ListAsync(client, "/api/invoices?status=approved");
        var rejected = await ListAsync(client, "/api/invoices?status=rejected");

        Guid[] expected = [.. ids[InvoiceStatus.NeedsReview], .. ids[InvoiceStatus.Failed], .. ids[InvoiceStatus.Processing]];
        Assert.Equal(expected, byDefault.Items.Select(i => i.Id));
        Assert.Equal(expected, open.Items.Select(i => i.Id));
        Assert.Equal(expected, otherCase.Items.Select(i => i.Id));
        Assert.Equal(ids[InvoiceStatus.Approved], approved.Items.Select(i => i.Id));
        Assert.Equal(ids[InvoiceStatus.Rejected], rejected.Items.Skip(1).Select(i => i.Id));
        Assert.All(rejected.Items, i => Assert.Equal(InvoiceStatus.Rejected, i.Status));
        Assert.Equal(new StatusCountsDto(Processing: 2, NeedsReview: 2, Approved: 2, Rejected: 3, Failed: 2), byDefault.Counts);
        Assert.Equal(byDefault.Counts, approved.Counts);
        Assert.Equal(byDefault.Counts, rejected.Counts);
    }

    [Fact]
    public async Task Open_lists_blocking_then_warning_then_clean_then_failed_then_processing()
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(Invoice(InvoiceStatus.Approved, "Known Supplies"));
        await SeedAsync(Invoice(InvoiceStatus.Rejected));
        // From the end of the list to its start, but the older one of each pair first, so that age alone gives another order.
        Guid[] processing = [await SeedLaterAsync(Invoice(InvoiceStatus.Processing)), await SeedLaterAsync(Invoice(InvoiceStatus.Processing))];
        Guid[] blocking = [await SeedLaterAsync(Invoice(InvoiceStatus.NeedsReview)), await SeedLaterAsync(Invoice(InvoiceStatus.NeedsReview))];
        Guid[] warning = [await SeedLaterAsync(WaitingWithAWarning()), await SeedLaterAsync(WaitingWithAWarning())];
        // An invoice with only a note and one without any problem are in the same group.
        Guid[] clean =
        [
            await SeedLaterAsync(Waiting("Known Supplies")),
            await SeedLaterAsync(Waiting("New Supplies")),
            await SeedLaterAsync(Waiting("Known Supplies")),
        ];
        Guid[] failed = [await SeedLaterAsync(Invoice(InvoiceStatus.Failed)), await SeedLaterAsync(Invoice(InvoiceStatus.Failed))];
        var newestProcessing = await SeedLaterAsync(Invoice(InvoiceStatus.Processing));

        var list = await ListAsync(client, "/api/invoices");

        Assert.Equal(
            [
                .. blocking.Reverse(), .. warning.Reverse(), .. clean.Reverse(), .. failed.Reverse(),
                newestProcessing, .. processing.Reverse(),
            ],
            list.Items.Select(i => i.Id));
        Assert.Equal(blocking[1], list.Waiting.FirstId);
    }

    [Fact]
    public async Task Each_open_invoice_has_the_same_problems_as_its_own_page()
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(
            Invoice(InvoiceStatus.Approved, "Known Supplies", "K-1"),
            Invoice(InvoiceStatus.NeedsReview),
            Waiting("Known Supplies"),
            Waiting("Known Supplies", "K-1"),
            Waiting("New Supplies", "N-1"),
            Waiting(" new  supplies ", "n-1"),
            WaitingWithAWarning(),
            With(Waiting(), i => i.Lines[0].Description = null),
            With(Waiting(), i => i.Lines[0].Amount = null),
            With(Waiting(), i => (i.Subtotal, i.Tax, i.Total) = (40m, 5m, 50m)),
            With(Waiting(), i => i.Total = 31m),
            With(Waiting(), i => i.Tax = 6m),
            Invoice(InvoiceStatus.Failed),
            Invoice(InvoiceStatus.Processing));

        var list = await ListAsync(client, "/api/invoices");

        Assert.Equal(13, list.Items.Count);
        foreach (var item in list.Items)
        {
            Assert.Equal((await DetailAsync(client, item.Id)).Problems, item.Problems);
        }

        string[] everyKind =
        [
            "duplicateInvoice invoiceNumber",
            "lineMismatch lines[1].amount",
            "missingField currency",
            "missingField invoiceDate",
            "missingField invoiceNumber",
            "missingField lines",
            "missingField lines[1].amount",
            "missingField lines[1].description",
            "missingField supplierName",
            "missingField total",
            "taxIncluded tax",
            "totalsMismatch subtotal",
            "totalsMismatch total",
            "unknownSupplier supplierName",
        ];
        Assert.Equal(
            everyKind,
            list.Items.SelectMany(i => i.Problems).Select(p => $"{p.Code} {p.Field}").Distinct().Order(StringComparer.Ordinal));
        Assert.Equal(2, list.Items.SelectMany(i => i.Problems).Where(p => p.Code == "duplicateInvoice").Select(p => p.Message).Distinct().Count());
        Assert.All(list.Items.Where(i => i.Status != InvoiceStatus.NeedsReview), i => Assert.Empty(i.Problems));
    }

    [Theory]
    [InlineData(InvoiceStatus.NeedsReview, true)]
    [InlineData(InvoiceStatus.Processing, true)]
    [InlineData(InvoiceStatus.Approved, true)]
    [InlineData(InvoiceStatus.Rejected, false)]
    [InlineData(InvoiceStatus.Failed, false)]
    [InlineData(null, false)]
    public async Task Two_waiting_invoices_with_the_same_number_are_both_possible_duplicates(InvoiceStatus? other, bool duplicates)
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(
            Waiting("Acme Ltd", "A-1"),
            Waiting("Acme Ltd", "A-2"),
            Waiting("Other Supplies", "A-1"));
        if (other is { } status)
        {
            await SeedAsync(Complete(Invoice(status, " acme  ltd ", "a-1")));
        }

        var list = await ListAsync(client, "/api/invoices");

        var found = list.Items.Where(i => i.Problems.Any(p => p.Code == "duplicateInvoice")).Select(i => i.InvoiceNumber);
        string[] expected = (duplicates, other) switch
        {
            (false, _) => [],
            (true, InvoiceStatus.NeedsReview) => ["A-1", "a-1"],
            _ => ["A-1"],
        };
        Assert.Equal(expected, found.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task The_summary_counts_problems_and_adds_up_totals_per_currency()
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(
            Waiting(),
            With(Waiting(), i => i.Lines[0].Amount = 20.5m),
            With(Waiting(), i => i.Currency = "USD"),
            WaitingWithAWarning(),
            With(Waiting(), i => i.Total = null),
            With(Waiting(), i => i.Currency = null),
            With(Waiting(), i => (i.Currency, i.Total) = ("CHF", 12.34m)),
            // None of these waits for review.
            Complete(Invoice(InvoiceStatus.Processing)),
            Complete(Invoice(InvoiceStatus.Failed)),
            Complete(Invoice(InvoiceStatus.Approved)),
            Complete(Invoice(InvoiceStatus.Rejected)));

        var waiting = (await ListAsync(client, "/api/invoices")).Waiting;

        // Not the first and the third: a new supplier is only a note.
        Assert.Equal(5, waiting.WithProblems);
        Assert.Equal([new("CHF", 12.34m), new("EUR", 90m), new("USD", 30m)], waiting.Totals);
    }

    [Fact]
    public async Task The_summary_of_no_waiting_invoices_is_empty()
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(Complete(Invoice(InvoiceStatus.Failed)));

        var waiting = (await ListAsync(client, "/api/invoices")).Waiting;

        Assert.Equal(0, waiting.WithProblems);
        Assert.Empty(waiting.Totals);
        Assert.Null(waiting.FirstId);
    }

    [Fact]
    public async Task The_summary_is_the_same_on_every_tab()
    {
        using var client = await SignedInAfterResetAsync();
        var first = await SeedAsync(WaitingWithAWarning());
        await SeedAsync(Waiting(), Complete(Invoice(InvoiceStatus.Approved)), Complete(Invoice(InvoiceStatus.Rejected)));

        foreach (var view in new[] { "open", "approved", "rejected" })
        {
            var waiting = (await ListAsync(client, $"/api/invoices?status={view}")).Waiting;

            Assert.Equal(1, waiting.WithProblems);
            Assert.Equal([new("EUR", 60m)], waiting.Totals);
            Assert.Equal(first.Id, waiting.FirstId);
        }
    }

    [Fact]
    public async Task At_most_200_waiting_invoices_are_listed_but_all_are_counted()
    {
        using var client = await SignedInAfterResetAsync();
        var oldest = await SeedAsync(WaitingWithAWarning());
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await SeedAsync([.. Enumerable.Range(0, 200).Select(_ => WaitingWithAWarning())]);
        var failed = await SeedAsync(Invoice(InvoiceStatus.Failed));

        var list = await ListAsync(client, "/api/invoices");

        Assert.Equal(200, list.Items.Count(i => i.Status == InvoiceStatus.NeedsReview));
        Assert.DoesNotContain(list.Items, i => i.Id == oldest.Id);
        Assert.Equal(failed.Id, list.Items[^1].Id);
        Assert.Equal(201, list.Counts.NeedsReview);
        Assert.Equal(201, list.Waiting.WithProblems);
        Assert.Equal([new("EUR", 201 * 30m)], list.Waiting.Totals);
    }

    [Theory]
    [InlineData(InvoiceStatus.Failed, "open")]
    [InlineData(InvoiceStatus.Approved, "approved")]
    [InlineData(InvoiceStatus.Rejected, "rejected")]
    public async Task List_ReturnsAtMost200_TheNewestOnes(InvoiceStatus status, string view)
    {
        using var client = await SignedInAfterResetAsync();
        var oldest = await SeedAsync(Invoice(status));
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await SeedAsync([.. Enumerable.Range(0, 200).Select(_ => Invoice(status))]);

        var list = await ListAsync(client, $"/api/invoices?status={view}");

        Assert.Equal(200, list.Items.Count);
        Assert.DoesNotContain(list.Items, i => i.Id == oldest.Id);
    }

    [Theory]
    [InlineData(InvoiceStatus.NeedsReview, "open")]
    [InlineData(InvoiceStatus.Failed, "open")]
    [InlineData(InvoiceStatus.Processing, "open")]
    [InlineData(InvoiceStatus.Approved, "approved")]
    [InlineData(InvoiceStatus.Rejected, "rejected")]
    public async Task List_InvoicesFromTheSameMoment_AreOrderedById(InvoiceStatus status, string view)
    {
        using var client = await SignedInAfterResetAsync();
        var first = Invoice(status);
        // Stored one by one, from the highest id to the lowest, so that the order they were written in is not the order expected.
        for (var n = 4; n >= 1; n--)
        {
            var invoice = Invoice(status);
            invoice.Id = new Guid(n, 0, 0, new byte[8]);
            invoice.CreatedAt = first.CreatedAt;
            await SeedAsync(invoice);
        }

        var list = await ListAsync(client, $"/api/invoices?status={view}");

        Assert.Equal(Enumerable.Range(1, 4).Select(n => new Guid(n, 0, 0, new byte[8])), list.Items.Select(i => i.Id));
    }

    [Theory]
    [InlineData("open")]
    [InlineData("approved")]
    [InlineData("rejected")]
    public async Task The_number_of_queries_does_not_grow_with_the_invoices(string view)
    {
        await factory.ResetAsync();
        var queries = new QueryCounter();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(
            services => services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(queries))));
        using var client = await ApiFactory.SignedInClientAsync(host);

        var forTwo = await QueriesWithAsync(2);
        var forTwenty = await QueriesWithAsync(18);

        Assert.True(forTwo > 0);
        Assert.Equal(forTwo, forTwenty);

        // Every invoice has its own supplier and number, so that nothing can be shared between them.
        async Task<int> QueriesWithAsync(int more)
        {
            await SeedAsync([.. Enumerable.Range(0, more).SelectMany(_ => Enum.GetValues<InvoiceStatus>())
                .Select(status => Complete(Invoice(status, $"Supplier {Guid.NewGuid()}", Guid.NewGuid().ToString())))]);
            queries.Reset();
            await ListAsync(client, $"/api/invoices?status={view}");
            return queries.Count;
        }
    }

    [Theory]
    [InlineData("needsReview")]
    [InlineData("failed")]
    [InlineData("processing")]
    [InlineData("nonsense")]
    [InlineData("7")]
    [InlineData("")]
    [InlineData("approved&status=rejected")]
    public async Task An_unknown_status_is_refused(string status)
    {
        using var client = await SignedInAfterResetAsync();

        using var response = await client.GetAsync($"/api/invoices?status={status}", Cancellation);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>(Cancellation);
        Assert.Equal("There is no such invoice status.", problem?.Title);
    }

    [Fact]
    public async Task List_SendsTheLevelAsAName_AndTheSumsOfAProblem()
    {
        using var client = await SignedInAfterResetAsync();
        await SeedAsync(With(Waiting(), i => i.Total = 31.5m));

        var json = await client.GetFromJsonAsync<JsonElement>("/api/invoices", Cancellation);

        var problems = json.GetProperty("items")[0].GetProperty("problems");
        Assert.Equal(["blocking", "note"], problems.EnumerateArray().Select(p => p.GetProperty("level").GetString()));
        var sum = problems[0].GetProperty("sum");
        Assert.Equal(30m, sum.GetProperty("expected").GetDecimal());
        Assert.Equal(31.5m, sum.GetProperty("stated").GetDecimal());
        Assert.Equal(1.5m, sum.GetProperty("difference").GetDecimal());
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
        var items = (await ListAsync(client, "/api/invoices")).Items;
        Assert.Equal([failed.Id, processing.Id], items.Select(i => i.Id));
        Assert.All(items, i => Assert.True(i.CanRetry));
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

    /// <summary>An invoice to review that has only the problems its supplier and its number give it.</summary>
    private Invoice Waiting(string? supplier = "Acme Ltd", string? number = null) =>
        Complete(Invoice(InvoiceStatus.NeedsReview, supplier, number ?? Guid.NewGuid().ToString("N")));

    /// <summary>The same with an amount that is not quantity times price, which is a warning.</summary>
    private Invoice WaitingWithAWarning()
    {
        var invoice = Waiting();
        invoice.Lines[0].Quantity = 3m;
        invoice.Lines[0].UnitPrice = 5m;
        return invoice;
    }

    /// <summary>Saves an invoice and moves the clock, so that the next one is newer.</summary>
    private async Task<Guid> SeedLaterAsync(Invoice invoice)
    {
        await SeedAsync(invoice);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        return invoice.Id;
    }

    /// <summary>Changes an invoice that is not saved yet.</summary>
    private static Invoice With(Invoice invoice, Action<Invoice> change)
    {
        change(invoice);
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
