using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Invoices;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

/// <summary>Makes invoices in the states that tests start from.</summary>
public static class TestInvoices
{
    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    /// <summary>A saved answer of the AI, with its invoice fields changed when asked.</summary>
    public static string Answer(string file, Action<JsonObject>? edit = null)
    {
        var json = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "AiAnswers", file));
        if (edit is null)
        {
            return json;
        }

        var answer = JsonNode.Parse(json)!;
        var text = answer["content"]!.AsArray().Last(block => (string?)block!["type"] == "text")!;
        var fields = JsonNode.Parse((string)text["text"]!)!.AsObject();
        edit(fields);
        text["text"] = fields.ToJsonString();
        return answer.ToJsonString();
    }

    public static Task<HttpResponseMessage> PostAnswerAsync(this HttpClient reader, Guid id, string answer) =>
        reader.PostAsync($"/api/ingest/{id}/answer", new StringContent(answer, Encoding.UTF8, "application/json"), Cancellation);

    /// <summary>A new invoice that waits for the reader's answer.</summary>
    public static async Task<Guid> NewProcessingAsync(this ApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var result = await scope.ServiceProvider.GetRequiredService<InvoiceService>().CreateAsync(
            new MemoryStream(ApiFactory.TinyPdf()), "invoice.pdf", InvoiceSource.Upload, Cancellation);
        return result.Invoice!.Id;
    }

    /// <summary>A new invoice whose answer has arrived and that waits for review.</summary>
    public static async Task<Guid> NewInReviewAsync(
        this ApiFactory factory, string file = "clean.json", Action<JsonObject>? edit = null)
    {
        var id = await factory.NewProcessingAsync();
        await factory.AnswerAsync(id, Answer(file, edit));
        return id;
    }

    /// <summary>Stores the reader's answer "clean.json" for a waiting invoice.</summary>
    public static Task AnswerAsync(this ApiFactory factory, Guid id) => factory.AnswerAsync(id, Answer("clean.json"));

    private static async Task AnswerAsync(this ApiFactory factory, Guid id, string answer)
    {
        using var reader = factory.ReaderClient();
        using var response = await reader.PostAnswerAsync(id, answer);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    /// <summary>The version a person gets to see who opens the invoice now.</summary>
    public static async Task<uint> VersionAsync(this HttpClient client, Guid id) =>
        (await client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{id}", ApiFactory.Json, Cancellation))!.Version;

    /// <summary>Approves the invoice as it is now, or as it was in the given version.</summary>
    public static async Task<HttpResponseMessage> ApproveAsync(
        this HttpClient client, Guid id, uint? version = null, bool? confirmDuplicate = null)
    {
        var body = new JsonObject { ["version"] = version ?? await client.VersionAsync(id) };
        if (confirmDuplicate is { } confirmed)
        {
            body["confirmDuplicate"] = confirmed;
        }

        return await client.PostAsJsonAsync($"/api/invoices/{id}/approve", body, Cancellation);
    }

    /// <summary>Rejects the invoice as it is now, or as it was in the given version.</summary>
    public static async Task<HttpResponseMessage> RejectAsync(this HttpClient client, Guid id, uint? version = null) =>
        await client.PostAsJsonAsync(
            $"/api/invoices/{id}/reject", new { version = version ?? await client.VersionAsync(id) }, Cancellation);

    /// <summary>The invoice as the database has it, with its lines in order.</summary>
    public static async Task<Invoice> StoredAsync(this ApiFactory factory, Guid id)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Invoices
            .AsNoTracking()
            .Include(i => i.Lines.OrderBy(l => l.Position))
            .SingleAsync(i => i.Id == id, Cancellation);
    }
}
