using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

public class ReviewTests(ApiFactory factory)
{
    private const string NoLongerChanged = "This invoice can no longer be changed.";
    private const string FixFirst = "Fix the highlighted problems first.";
    private const string ApprovedDuplicate = "An approved invoice from this supplier already has this number.";
    private const string ChangedMeanwhile = "The invoice was changed in the meantime.";

    private static readonly string[] SentFields =
        ["supplierName", "invoiceNumber", "invoiceDate", "dueDate", "currency", "lines", "subtotal", "tax", "total", "version"];

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Save_FixingTheTotal_RemovesTheTotalsProblem_AndAllowsApproval()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync("totals-mismatch.json");
        var before = await DetailAsync(client, id);
        Assert.False(before.CanApprove);
        Assert.Contains(before.Problems, problem => problem.Code == "totalsMismatch");
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        var saved = await SaveAsync(client, id, fields => fields["total"] = 309.4m);

        Assert.DoesNotContain(saved.Problems, problem => problem.Code == "totalsMismatch");
        Assert.True(saved.CanApprove);
        Assert.Equal(309.4m, saved.Total);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(309.4m, stored.Total);
        Assert.Equal(2, stored.Lines.Count);
        Assert.True(stored.UpdatedAt - stored.CreatedAt >= TimeSpan.FromMinutes(1));

        using var approved = await client.ApproveAsync(id);
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);
    }

    [Fact]
    public async Task Save_StoresTheCleanedFields_AndTheKeys_AndReplacesTheLines()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        var saved = await SaveAsync(client, id, fields =>
        {
            fields["supplierName"] = "  Green   Field\u0000 Traders ";
            fields["invoiceNumber"] = " gf-7 ";
            fields["invoiceDate"] = "2026-11-05";
            fields["dueDate"] = null;
            fields["currency"] = "usd";
            fields["subtotal"] = 10.005m;
            fields["tax"] = null;
            fields["total"] = 10.005m;
            fields["lines"] = new JsonArray(Line("  Seeds ", 2.00005m, 5.00001m, 10.005m));
        });

        Assert.Equal("Green Field Traders", saved.SupplierName);
        Assert.Equal("Seeds", Assert.Single(saved.Lines).Description);
        var stored = await factory.StoredAsync(id);
        Assert.Equal("Green Field Traders", stored.SupplierName);
        Assert.Equal("GREEN FIELD TRADERS", stored.SupplierKey);
        Assert.Equal("gf-7", stored.InvoiceNumber);
        Assert.Equal("GF-7", stored.InvoiceNumberKey);
        Assert.Equal(new DateOnly(2026, 11, 5), stored.InvoiceDate);
        Assert.Null(stored.DueDate);
        Assert.Equal("USD", stored.Currency);
        Assert.Equal(10.01m, stored.Subtotal);
        Assert.Null(stored.Tax);
        Assert.Equal(10.01m, stored.Total);
        var line = Assert.Single(stored.Lines);
        Assert.Equal(0, line.Position);
        Assert.Equal("Seeds", line.Description);
        Assert.Equal(2.0001m, line.Quantity);
        Assert.Equal(5m, line.UnitPrice);
        Assert.Equal(10.01m, line.Amount);
    }

    [Fact]
    public async Task Save_WithACurrencyOfFourLetters_Returns400_NamingCurrency()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await PutAsync(client, id, fields => fields["currency"] = "EURO");

        await AssertInvalidAsync(response, "currency", "Use a three-letter currency code.");
        Assert.Equal("EUR", (await factory.StoredAsync(id)).Currency);
    }

    [Fact]
    public async Task Save_WithASupplierOf201Characters_Returns400()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await PutAsync(client, id, fields => fields["supplierName"] = new string('a', 201));

        await AssertInvalidAsync(response, "supplierName", "Use at most 200 characters.");
        Assert.Equal("Blue Harbor Supplies", (await factory.StoredAsync(id)).SupplierName);
    }

    // Written as text, because a double cannot tell the maximum from the next larger number.
    [Theory]
    [InlineData("total", "1000000000")]
    [InlineData("total", "999999999.99000001")]
    [InlineData("subtotal", "-999999999.99000001")]
    [InlineData("tax", "999999999.99000001")]
    [InlineData("lines[0].amount", "999999999.99000001")]
    [InlineData("lines[0].unitPrice", "999999999.99000001")]
    [InlineData("lines[0].quantity", "999999.99990001")]
    public async Task Save_WithANumberAboveTheMaximum_Returns400(string field, string number)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        var before = await factory.StoredAsync(id);

        using var response = await PutAsync(client, id, fields => SetNumber(fields, field, number));

        await AssertInvalidAsync(response, field, "The number is too large.");
        Assert.Equal(before.Version, (await factory.StoredAsync(id)).Version);
    }

    [Fact]
    public async Task Save_WithTheExactMaximum_StoresIt()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        await SaveAsync(client, id, fields =>
        {
            SetNumber(fields, "total", "999999999.99");
            SetNumber(fields, "subtotal", "-999999999.99");
            SetNumber(fields, "lines[0].quantity", "999999.9999");
        });

        var stored = await factory.StoredAsync(id);
        Assert.Equal(999_999_999.99m, stored.Total);
        Assert.Equal(-999_999_999.99m, stored.Subtotal);
        Assert.Equal(999_999.9999m, stored.Lines[0].Quantity);
    }

    [Fact]
    public async Task Save_WithALineDescriptionOf501Characters_Returns400()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await PutAsync(client, id, fields => fields["lines"]![0]!["description"] = new string('a', 501));

        await AssertInvalidAsync(response, "lines[0].description", "Use at most 500 characters.");
    }

    [Fact]
    public async Task Save_With201Lines_Returns400()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await PutAsync(client, id, fields =>
            fields["lines"] = new JsonArray([.. Enumerable.Range(0, 201).Select(_ => Line("Item", 1, 1, 1))]));

        await AssertInvalidAsync(response, "lines", "An invoice can have at most 200 lines.");
        Assert.Equal(2, (await factory.StoredAsync(id)).Lines.Count);
    }

    [Theory]
    [InlineData("invoiceDate", "1999-12-31")]
    [InlineData("dueDate", "2101-01-01")]
    public async Task Save_WithADateOutsideTheAllowedRange_Returns400_NamingIt(string field, string date)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await PutAsync(client, id, fields => fields[field] = date);

        await AssertInvalidAsync(response, field, "The date must be between 2000-01-01 and 2100-12-31.");
        var stored = await factory.StoredAsync(id);
        Assert.Equal(new DateOnly(2026, 12, 1), stored.InvoiceDate);
        Assert.Equal(new DateOnly(2026, 12, 31), stored.DueDate);
    }

    [Fact]
    public async Task Save_WithANullLine_IgnoresIt()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        var saved = await SaveAsync(client, id, fields => fields["lines"]!.AsArray().Insert(0, null));

        string[] remaining = ["A4 copy paper, box", "Delivery"];
        Assert.Equal(remaining, saved.Lines.Select(line => line.Description));
        var stored = (await factory.StoredAsync(id)).Lines;
        Assert.Equal([0, 1], stored.Select(line => line.Position));
        Assert.Equal(remaining, stored.Select(line => line.Description));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Save_WithoutLines_TreatsThemAsNone(bool sentAsNull)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        var saved = await SaveAsync(client, id, fields =>
        {
            if (sentAsNull)
            {
                fields["lines"] = null;
            }
            else
            {
                fields.Remove("lines");
            }
        });

        Assert.Empty(saved.Lines);
        Assert.Contains(saved.Problems, problem => problem.Field == "lines");
        Assert.Empty((await factory.StoredAsync(id)).Lines);
    }

    [Fact]
    public async Task Save_WithNegativeAmountsThatAddUp_CanBeApproved()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        var saved = await SaveAsync(client, id, fields =>
        {
            fields["lines"] = new JsonArray(Line("Returned paper", -2, 24.5m, -49m));
            fields["subtotal"] = -49m;
            fields["tax"] = -9.31m;
            fields["total"] = -58.31m;
        });

        Assert.True(saved.CanApprove);
        using var approved = await client.ApproveAsync(id);
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);
        Assert.Equal(-58.31m, (await factory.StoredAsync(id)).Total);
    }

    [Fact]
    public async Task Save_AnApprovedInvoice_Returns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewApprovedAsync(client);
        var detail = await DetailAsync(client, id);

        using var response = await client.PutAsJsonAsync(
            $"/api/invoices/{id}", new { supplierName = "Someone Else", lines = detail.Lines, version = detail.Version }, Cancellation);

        await AssertProblemAsync(response, NoLongerChanged);
        var stored = await factory.StoredAsync(id);
        Assert.Equal("Blue Harbor Supplies", stored.SupplierName);
        Assert.Equal(309.4m, stored.Total);
    }

    [Fact]
    public async Task Save_AfterASaveItDidNotSee_Returns409_AndKeepsTheInvoice()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        await using var host = WithInterceptor(new SomeoneElseSavesFirst(factory));
        using var late = await ApiFactory.SignedInClientAsync(host);

        using var response = await PutAsync(late, id, fields => fields["lines"] = new JsonArray(Line("Other", 1, 1, 1)));

        await AssertProblemAsync(response, ChangedMeanwhile);
        Assert.Equal(2, (await factory.StoredAsync(id)).Lines.Count);
    }

    [Fact]
    public async Task Save_ChangingTheNumberToThatOfAnApprovedInvoice_SetsNeedsDuplicateConfirmation_AndApproveWithoutItReturns409()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await NewWithNumberAsync("BH-2000");
        Assert.False((await DetailAsync(client, id)).NeedsDuplicateConfirmation);

        var saved = await SaveAsync(client, id, fields => fields["invoiceNumber"] = " bh-1001 ");

        Assert.True(saved.NeedsDuplicateConfirmation);
        Assert.Contains(saved.Problems, problem => problem.Code == "duplicateInvoice");
        using var response = await client.ApproveAsync(id);
        await AssertNeedsConfirmationAsync(response);
        Assert.Equal(InvoiceStatus.NeedsReview, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Save_ChangingTheNumberAwayFromTheApprovedOne_NeedsNoConfirmation()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await factory.NewInReviewAsync();
        Assert.True((await DetailAsync(client, id)).NeedsDuplicateConfirmation);

        var saved = await SaveAsync(client, id, fields => fields["invoiceNumber"] = "BH-2000");

        Assert.False(saved.NeedsDuplicateConfirmation);
        Assert.DoesNotContain(saved.Problems, problem => problem.Code == "duplicateInvoice");
        using var response = await client.ApproveAsync(id);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Save_OnAnInvoiceTypedInByHand_WithTheNumberOfAnApprovedInvoice_SetsNeedsDuplicateConfirmation()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await NewFailedAsync();
        using var entered = await client.PostAsync($"/api/invoices/{id}/enter-by-hand", null, Cancellation);
        Assert.Equal(HttpStatusCode.OK, entered.StatusCode);

        var saved = await SaveAsync(client, id, fields =>
        {
            fields["supplierName"] = "Blue Harbor Supplies";
            fields["invoiceNumber"] = "BH-1001";
        });

        Assert.True(saved.NeedsDuplicateConfirmation);
        Assert.True(saved.EnteredByHand);
    }

    [Fact]
    public async Task Approve_WithAMissingRequiredField_Returns409_WithTheProblems_AndStaysNeedsReview()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync("missing-invoice-number.json");
        var detail = await DetailAsync(client, id);

        using var response = await client.ApproveAsync(id);

        var problem = await AssertProblemAsync(response, FixFirst);
        Assert.Equal(detail.Problems, Problems(problem));
        Assert.Contains(Problems(problem), p => p is { Code: "missingField", Field: "invoiceNumber", Level: ProblemLevel.Blocking });
        var sent = ((JsonElement)problem.Extensions["problems"]!)[0];
        Assert.Equal("blocking", sent.GetProperty("level").GetString());
        Assert.Equal(["code", "field", "level", "title", "message", "sum"], sent.EnumerateObject().Select(p => p.Name));
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Null(stored.DecidedAt);
    }

    [Fact]
    public async Task Approve_WithTotalsThatDoNotAddUp_Returns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync("totals-mismatch.json");

        using var response = await client.ApproveAsync(id);

        var problem = await AssertProblemAsync(response, FixFirst);
        Assert.Contains(Problems(problem), p => p.Code == "totalsMismatch");
        Assert.Equal(InvoiceStatus.NeedsReview, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Approve_WithOnlyWarnings_Succeeds()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        await factory.NewInReviewAsync();
        var detail = await DetailAsync(client, id);
        Assert.Contains(detail.Problems, problem => problem.Code == "duplicateInvoice");
        Assert.Contains(detail.Problems, problem => problem.Code == "unknownSupplier");
        Assert.False(detail.NeedsDuplicateConfirmation);

        using var response = await client.ApproveAsync(id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(InvoiceStatus.Approved, (await factory.StoredAsync(id)).Status);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(false)]
    public async Task Approve_ADuplicateOfAnApprovedInvoice_WithoutConfirmation_Returns409_AndStaysNeedsReview(bool? confirmDuplicate)
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await factory.NewInReviewAsync();
        Assert.True((await DetailAsync(client, id)).NeedsDuplicateConfirmation);
        var before = await factory.StoredAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await client.ApproveAsync(id, confirmDuplicate: confirmDuplicate);

        await AssertNeedsConfirmationAsync(response);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Equal(before.UpdatedAt, stored.UpdatedAt);
        Assert.Null(stored.DecidedAt);
    }

    [Fact]
    public async Task Approve_ADuplicateOfAnApprovedInvoice_WithConfirmation_Succeeds()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await factory.NewInReviewAsync();

        using var response = await client.ApproveAsync(id, confirmDuplicate: true);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(InvoiceStatus.Approved, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Approve_WithConfirmationButABlockingProblem_Returns409_WithTheProblems()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await factory.NewInReviewAsync();
        await SaveAsync(client, id, fields => fields["total"] = 1000m);

        using var response = await client.ApproveAsync(id, confirmDuplicate: true);

        var problem = await AssertProblemAsync(response, FixFirst);
        Assert.Contains(Problems(problem), p => p.Code == "totalsMismatch");
        Assert.Contains(Problems(problem), p => p.Code == "duplicateInvoice");
        Assert.Equal(InvoiceStatus.NeedsReview, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Approve_WhenTheOtherCopyWasApprovedMeanwhile_AsksForConfirmation()
    {
        using var client = await SignedInAfterResetAsync();
        var first = await factory.NewInReviewAsync();
        var second = await factory.NewInReviewAsync();
        Assert.False((await DetailAsync(client, second)).NeedsDuplicateConfirmation);
        using var approved = await client.ApproveAsync(first);
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);

        using var response = await client.ApproveAsync(second);

        await AssertNeedsConfirmationAsync(response);
        Assert.Equal(InvoiceStatus.NeedsReview, (await factory.StoredAsync(second)).Status);
    }

    [Fact]
    public async Task Approve_ADuplicateOfARejectedInvoice_NeedsNoConfirmation()
    {
        using var client = await SignedInAfterResetAsync();
        var first = await factory.NewInReviewAsync();
        using var rejected = await client.RejectAsync(first);
        Assert.Equal(HttpStatusCode.OK, rejected.StatusCode);
        var second = await factory.NewInReviewAsync();

        using var response = await client.ApproveAsync(second);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Approve_SetsApproved_AndDecidedAt()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await client.ApproveAsync(id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceDetailDto>(response);
        Assert.Equal(InvoiceStatus.Approved, invoice.Status);
        Assert.False(invoice.CanApprove);
        Assert.False(invoice.NeedsDuplicateConfirmation);
        Assert.Empty(invoice.Problems);
        Assert.Equal(2, invoice.Lines.Count);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Approved, stored.Status);
        Assert.NotNull(stored.DecidedAt);
        Assert.Equal(stored.UpdatedAt, stored.DecidedAt);
        Assert.True(stored.DecidedAt - stored.CreatedAt >= TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task Approve_AfterASaveItDidNotSee_Returns409_AndStaysInReview()
    {
        await factory.ResetAsync();
        var id = await factory.NewInReviewAsync();
        await using var host = WithInterceptor(new SomeoneElseSavesFirst(factory));
        using var client = await ApiFactory.SignedInClientAsync(host);

        using var response = await client.ApproveAsync(id);

        await AssertProblemAsync(response, ChangedMeanwhile);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Null(stored.DecidedAt);
    }

    [Fact]
    public async Task Reject_AfterASaveItDidNotSee_Returns409_AndStaysInReview()
    {
        await factory.ResetAsync();
        var id = await factory.NewInReviewAsync();
        await using var host = WithInterceptor(new SomeoneElseSavesFirst(factory));
        using var client = await ApiFactory.SignedInClientAsync(host);

        using var response = await client.RejectAsync(id);

        await AssertProblemAsync(response, ChangedMeanwhile);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Null(stored.DecidedAt);
    }

    [Fact]
    public async Task Approve_MakesTheSupplierKnown_ForTheNextInvoice()
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);

        var next = await DetailAsync(client, await NewWithNumberAsync("BH-2000"));

        Assert.DoesNotContain(next.Problems, problem => problem.Code == "unknownSupplier");
    }

    [Fact]
    public async Task Reject_SetsRejected_AndItNoLongerCountsAsADuplicate()
    {
        using var client = await SignedInAfterResetAsync();
        var first = await factory.NewInReviewAsync();
        var second = await factory.NewInReviewAsync();

        using var response = await client.RejectAsync(first);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(InvoiceStatus.Rejected, (await ReadAsync<InvoiceDetailDto>(response)).Status);
        Assert.Equal(InvoiceStatus.Rejected, (await factory.StoredAsync(first)).Status);
        Assert.DoesNotContain((await DetailAsync(client, second)).Problems, problem => problem.Code == "duplicateInvoice");
    }

    [Fact]
    public async Task Reject_SetsRejected_AndDecidedAt()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync("totals-mismatch.json");
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await client.RejectAsync(id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Rejected, stored.Status);
        Assert.NotNull(stored.DecidedAt);
        Assert.Equal(stored.UpdatedAt, stored.DecidedAt);
        Assert.True(stored.DecidedAt - stored.CreatedAt >= TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task Reject_AnApprovedInvoice_Returns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewApprovedAsync(client);

        using var response = await client.RejectAsync(id);

        await AssertProblemAsync(response, NoLongerChanged);
        Assert.Equal(InvoiceStatus.Approved, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Approve_Twice_SecondReturns409()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewApprovedAsync(client);
        var first = await factory.StoredAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await client.ApproveAsync(id);

        await AssertProblemAsync(response, NoLongerChanged);
        Assert.Equal(first.DecidedAt, (await factory.StoredAsync(id)).DecidedAt);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    [InlineData("POST", "/reject")]
    public async Task Change_WithAnOutdatedVersion_Returns409_AndChangesNothing(string method, string action)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        var seen = await client.VersionAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await SaveAsync(client, id, fields => fields["lines"]![0]!["description"] = "Changed by someone else");
        var before = await factory.StoredAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await SendAsync(client, method, id, action, new { supplierName = "Someone Else", version = seen });

        await AssertProblemAsync(response, ChangedMeanwhile);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(before.Version, stored.Version);
        Assert.Equal(before.UpdatedAt, stored.UpdatedAt);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Equal("Blue Harbor Supplies", stored.SupplierName);
        Assert.Equal(["Changed by someone else", "Delivery"], stored.Lines.Select(line => line.Description));
    }

    [Theory]
    [InlineData("total")]
    [InlineData("invoiceNumber")]
    public async Task Approve_WithAnOutdatedVersion_SaysSo_BeforeAnyProblemOrQuestion(string changed)
    {
        using var client = await SignedInAfterResetAsync();
        await NewApprovedAsync(client);
        var id = await NewWithNumberAsync("BH-2000");
        var seen = await client.VersionAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await SaveAsync(client, id, fields => fields[changed] = changed == "total" ? 1000m : "BH-1001");

        using var response = await client.ApproveAsync(id, seen);

        var problem = await AssertProblemAsync(response, ChangedMeanwhile);
        Assert.DoesNotContain("problems", problem.Extensions.Keys);
        Assert.DoesNotContain("code", problem.Extensions.Keys);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    [InlineData("POST", "/reject")]
    public async Task Change_OfADecidedInvoice_WithAnOutdatedVersion_SaysThatItIsDecided(string method, string action)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        var seen = await client.VersionAsync(id);
        using var approved = await client.ApproveAsync(id, seen);
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);

        using var response = await SendAsync(client, method, id, action, new { version = seen });

        await AssertProblemAsync(response, NoLongerChanged);
    }

    [Theory]
    [InlineData("PUT", "", """{"supplierName":"Someone Else"}""")]
    [InlineData("PUT", "", """{"supplierName":"Someone Else","version":null}""")]
    [InlineData("POST", "/approve", "{}")]
    [InlineData("POST", "/approve", """{"confirmDuplicate":true}""")]
    [InlineData("POST", "/reject", "{}")]
    public async Task Change_WithoutAVersion_Returns400_NamingIt(string method, string action, string body)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();

        using var response = await SendAsync(client, method, id, action, JsonNode.Parse(body));

        await AssertInvalidAsync(response, "version", "The version of the invoice is missing.");
        await AssertUntouchedAsync(id);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    [InlineData("POST", "/reject")]
    public async Task Change_WithoutABody_Returns400(string method, string action)
    {
        await factory.ResetAsync();
        // As deployed: in development the refusal is also thrown and logged with its stack trace.
        await using var host = factory.HostWith(("environment", "Production"));
        using var client = await ApiFactory.SignedInClientAsync(host);
        var id = await factory.NewInReviewAsync();
        using var request = new HttpRequestMessage(new HttpMethod(method), $"/api/invoices/{id}{action}");

        using var response = await client.SendAsync(request, Cancellation);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        await AssertUntouchedAsync(id);
    }

    [Theory]
    [InlineData("/approve")]
    [InlineData("/reject")]
    public async Task Decision_WithTheVersionFromTheSaveAnswer_Succeeds_AndAnswersWithTheNewVersion(string action)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        var seen = await client.VersionAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        var saved = await SaveAsync(client, id, fields => fields["lines"]![0]!["description"] = "Copy paper");
        Assert.NotEqual(seen, saved.Version);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        using var response = await SendAsync(client, "POST", id, action, new { version = saved.Version });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var decided = await ReadAsync<InvoiceDetailDto>(response);
        Assert.NotEqual(saved.Version, decided.Version);
        Assert.Equal((await factory.StoredAsync(id)).Version, decided.Version);
    }

    [Fact]
    public async Task Save_WithTheVersionFromTheEnterByHandAnswer_Succeeds()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        using var entered = await client.PostAsync($"/api/invoices/{id}/enter-by-hand", null, Cancellation);
        var version = (await ReadAsync<InvoiceDetailDto>(entered)).Version;

        using var response = await SendAsync(client, "PUT", id, "", new { supplierName = "Someone Else", version });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Someone Else", (await factory.StoredAsync(id)).SupplierName);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    [InlineData("POST", "/reject")]
    public async Task Change_OfAnInvoiceThatIsBeingRead_Returns409_SayingSo(string method, string action)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewProcessingAsync();

        using var response = await SendAsync(client, method, id, action, new { version = await client.VersionAsync(id) });

        await AssertProblemAsync(response, "This invoice is still being read.");
        Assert.Equal(InvoiceStatus.Processing, (await factory.StoredAsync(id)).Status);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    public async Task Change_OfAFailedInvoice_Returns409_SayingWhatToDo(string method, string action)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();

        using var response = await SendAsync(client, method, id, action, new { version = await client.VersionAsync(id) });

        await AssertProblemAsync(response, "This invoice could not be read. Send it again or type it in by hand first.");
        Assert.Equal(InvoiceStatus.Failed, (await factory.StoredAsync(id)).Status);
    }

    [Fact]
    public async Task Reject_AFailedInvoice_SetsRejected_ClearsTheReason_AndSetsDecidedAt()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await client.RejectAsync(id);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoice = await ReadAsync<InvoiceDetailDto>(response);
        Assert.Equal(InvoiceStatus.Rejected, invoice.Status);
        Assert.Null(invoice.FailureReason);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Rejected, stored.Status);
        Assert.Null(stored.FailureReason);
        Assert.NotNull(stored.DecidedAt);
        Assert.Equal(stored.UpdatedAt, stored.DecidedAt);
        Assert.True(stored.DecidedAt - stored.CreatedAt >= TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task Reject_AFailedInvoice_WithAnOutdatedVersion_Returns409_AndStaysFailed()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        var seen = await client.VersionAsync(id);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        factory.Reader.Reachable = false;
        using var retried = await client.PostAsync($"/api/invoices/{id}/retry", null, Cancellation);
        Assert.Equal(HttpStatusCode.OK, retried.StatusCode);
        var before = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Failed, before.Status);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));

        using var response = await client.RejectAsync(id, seen);

        await AssertProblemAsync(response, ChangedMeanwhile);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Failed, stored.Status);
        Assert.Equal(before.FailureReason, stored.FailureReason);
        Assert.Equal(before.UpdatedAt, stored.UpdatedAt);
        Assert.Null(stored.DecidedAt);
    }

    [Theory]
    [InlineData("retry", "This invoice cannot be sent again yet.")]
    [InlineData("enter-by-hand", "Only a failed invoice can be typed in by hand.")]
    public async Task RetryOrEnterByHand_AfterAFailedInvoiceWasRejected_Returns409(string action, string title)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        using var rejected = await client.RejectAsync(id);
        Assert.Equal(HttpStatusCode.OK, rejected.StatusCode);

        using var response = await client.PostAsync($"/api/invoices/{id}/{action}", null, Cancellation);

        await AssertProblemAsync(response, title);
        Assert.Equal(InvoiceStatus.Rejected, (await factory.StoredAsync(id)).Status);
        Assert.Empty(factory.Reader.Sent);
    }

    [Fact]
    public async Task Answer_AfterAFailedInvoiceWasRejected_Returns409_AndChangesNothing()
    {
        using var client = await SignedInAfterResetAsync();
        var id = await NewFailedAsync();
        using var rejected = await client.RejectAsync(id);
        Assert.Equal(HttpStatusCode.OK, rejected.StatusCode);
        var before = await factory.StoredAsync(id);
        using var reader = factory.ReaderClient();

        using var response = await reader.PostAnswerAsync(id, TestInvoices.Answer("clean.json"));

        await AssertProblemAsync(response, "This invoice is not waiting for an answer.");
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.Rejected, stored.Status);
        Assert.Equal(before.Version, stored.Version);
        Assert.Null(stored.SupplierName);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    [InlineData("POST", "/reject")]
    public async Task Change_OfARejectedInvoice_Returns409(string method, string action)
    {
        using var client = await SignedInAfterResetAsync();
        var id = await factory.NewInReviewAsync();
        using var rejected = await client.RejectAsync(id);
        Assert.Equal(HttpStatusCode.OK, rejected.StatusCode);

        using var response = await SendAsync(client, method, id, action, new { version = await client.VersionAsync(id) });

        await AssertProblemAsync(response, NoLongerChanged);
        Assert.Equal(InvoiceStatus.Rejected, (await factory.StoredAsync(id)).Status);
    }

    [Theory]
    [InlineData("GET", "")]
    [InlineData("POST", "")]
    [InlineData("GET", "/export.csv")]
    [InlineData("GET", "/{id}")]
    [InlineData("GET", "/{id}/file")]
    [InlineData("POST", "/{id}/retry")]
    [InlineData("POST", "/{id}/enter-by-hand")]
    [InlineData("PUT", "/{id}")]
    [InlineData("POST", "/{id}/approve")]
    [InlineData("POST", "/{id}/reject")]
    public async Task InvoiceRoute_WithoutSignIn_Returns401(string method, string path)
    {
        await factory.ResetAsync();
        var id = await factory.NewInReviewAsync();
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(
            new HttpMethod(method), "/api/invoices" + path.Replace("{id}", id.ToString(), StringComparison.Ordinal));
        if (path.Contains("{id}", StringComparison.Ordinal) && method != "GET")
        {
            var version = (await factory.StoredAsync(id)).Version;
            request.Content = JsonContent.Create(new { supplierName = "Someone Else", version });
        }

        using var response = await client.SendAsync(request, Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Equal("Blue Harbor Supplies", stored.SupplierName);
    }

    [Theory]
    [InlineData("PUT", "")]
    [InlineData("POST", "/approve")]
    [InlineData("POST", "/reject")]
    [InlineData("POST", "/retry")]
    [InlineData("POST", "/enter-by-hand")]
    public async Task ChangingEndpoints_WithAnUnknownId_Return404(string method, string action)
    {
        using var client = await SignedInAfterResetAsync();
        using var request = new HttpRequestMessage(new HttpMethod(method), $"/api/invoices/{Guid.NewGuid()}{action}")
        {
            Content = JsonContent.Create(new { supplierName = "Someone Else", version = 1 }),
        };

        using var response = await client.SendAsync(request, Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> WithInterceptor(IInterceptor interceptor) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(
            services => services.ConfigureDbContext<AppDbContext>(options => options.AddInterceptors(interceptor))));

    private async Task<HttpClient> SignedInAfterResetAsync()
    {
        await factory.ResetAsync();
        return await factory.SignedInClientAsync();
    }

    /// <summary>The saved answer "clean.json" under another invoice number.</summary>
    private Task<Guid> NewWithNumberAsync(string number) =>
        factory.NewInReviewAsync(edit: fields => fields["invoiceNumber"] = number);

    private async Task<Guid> NewApprovedAsync(HttpClient client)
    {
        var id = await factory.NewInReviewAsync();
        using var response = await client.ApproveAsync(id);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return id;
    }

    private async Task<Guid> NewFailedAsync()
    {
        var id = await factory.NewProcessingAsync();
        using var reader = factory.ReaderClient();
        using var response = await reader.PostAsJsonAsync($"/api/ingest/{id}/failure", new { reason = "Busy." }, Cancellation);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        return id;
    }

    private static JsonObject Line(string description, decimal quantity, decimal unitPrice, decimal amount) => new()
    {
        ["description"] = description,
        ["quantity"] = quantity,
        ["unitPrice"] = unitPrice,
        ["amount"] = amount,
    };

    private static void SetNumber(JsonObject fields, string field, string number)
    {
        const string firstLine = "lines[0].";
        var ofLine = field.StartsWith(firstLine, StringComparison.Ordinal);
        var target = ofLine ? fields["lines"]![0]!.AsObject() : fields;
        target[ofLine ? field[firstLine.Length..] : field] = JsonNode.Parse(number);
    }

    private static async Task<InvoiceDetailDto> DetailAsync(HttpClient client, Guid id) =>
        (await client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{id}", ApiFactory.Json, Cancellation))!;

    /// <summary>Sends back the version and the fields the invoice has, after the change, as the review page does.</summary>
    private static async Task<HttpResponseMessage> PutAsync(HttpClient client, Guid id, Action<JsonObject> edit)
    {
        var detail = (await client.GetFromJsonAsync<JsonObject>($"/api/invoices/{id}", Cancellation))!;
        var fields = new JsonObject(SentFields.Select(
            name => KeyValuePair.Create(name, detail[name]?.DeepClone())));
        edit(fields);
        return await client.PutAsJsonAsync($"/api/invoices/{id}", fields, Cancellation);
    }

    private static async Task<InvoiceDetailDto> SaveAsync(HttpClient client, Guid id, Action<JsonObject> edit)
    {
        using var response = await PutAsync(client, id, edit);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await ReadAsync<InvoiceDetailDto>(response);
    }

    /// <summary>Sends exactly this body to one of the routes that change an invoice.</summary>
    private static async Task<HttpResponseMessage> SendAsync(
        HttpClient client, string method, Guid id, string action, object? body)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), $"/api/invoices/{id}{action}")
        {
            Content = JsonContent.Create(body),
        };
        return await client.SendAsync(request, Cancellation);
    }

    private async Task AssertUntouchedAsync(Guid id)
    {
        var stored = await factory.StoredAsync(id);
        Assert.Equal(InvoiceStatus.NeedsReview, stored.Status);
        Assert.Equal("Blue Harbor Supplies", stored.SupplierName);
        Assert.Null(stored.DecidedAt);
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<T>(ApiFactory.Json, Cancellation))!;

    private static async Task<ProblemDetails> AssertProblemAsync(HttpResponseMessage response, string title)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var problem = await ReadAsync<ProblemDetails>(response);
        Assert.Equal(title, problem.Title);
        return problem;
    }

    private static async Task AssertNeedsConfirmationAsync(HttpResponseMessage response)
    {
        var problem = await AssertProblemAsync(response, ApprovedDuplicate);
        Assert.Equal("duplicateNeedsConfirmation", ((JsonElement)problem.Extensions["code"]!).GetString());
    }

    private static List<Problem> Problems(ProblemDetails problem) =>
        ((JsonElement)problem.Extensions["problems"]!).Deserialize<List<Problem>>(ApiFactory.Json)!;

    /// <param name="field">The field as <see cref="Problem"/> would name it.</param>
    private static async Task AssertInvalidAsync(HttpResponseMessage response, string field, string message)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await ReadAsync<HttpValidationProblemDetails>(response);
        var (key, messages) = Assert.Single(problem.Errors);
        Assert.Equal(field, key);
        Assert.Equal(message, Assert.Single(messages));
    }
}
