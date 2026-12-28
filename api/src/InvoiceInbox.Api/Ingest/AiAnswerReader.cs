using System.Text.Json;
using InvoiceInbox.Api.Invoices;

namespace InvoiceInbox.Api.Ingest;

/// <summary>Either the fields of an invoice or a reason, in plain words, why there are none.</summary>
public abstract record AiReadResult
{
    public sealed record Read(InvoiceFields Fields) : AiReadResult;

    public sealed record Failed(string Reason) : AiReadResult;
}

/// <summary>
/// Reads the body of a Claude Messages response. Nothing in it is trusted: each value is taken by its JSON kind
/// and checked, and one that does not fit is left empty.
/// </summary>
public static class AiAnswerReader
{
    private const string NotUnderstood = "The reader's answer could not be understood.";

    public static AiReadResult Read(string answerJson)
    {
        try
        {
            using var answer = JsonDocument.Parse(answerJson);
            return ReadAnswer(answer.RootElement);
        }
        catch (Exception)
        {
            // Whatever is wrong with the answer, the caller gets a reason and never an exception.
            return new AiReadResult.Failed(NotUnderstood);
        }
    }

    private static AiReadResult ReadAnswer(JsonElement answer)
    {
        if (answer.ValueKind != JsonValueKind.Object)
        {
            return new AiReadResult.Failed(NotUnderstood);
        }

        if (Text(answer, "type") == "error")
        {
            return new AiReadResult.Failed("The AI service returned an error.");
        }

        var stopReason = Text(answer, "stop_reason");
        if (stopReason != "end_turn")
        {
            return new AiReadResult.Failed(stopReason switch
            {
                null => NotUnderstood,
                "max_tokens" or "model_context_window_exceeded" => "The AI's answer was cut off before it finished.",
                "refusal" => "The AI declined to read this file.",
                "schema_enforcement_failed" => "The AI's answer did not match the expected format.",
                _ => "The AI stopped for an unexpected reason.",
            });
        }

        // Earlier entries hold thinking or remarks; the fields are in the last text entry.
        var block = Objects(answer, "content").LastOrDefault(entry => Text(entry, "type") == "text");
        if (block.ValueKind != JsonValueKind.Object || Text(block, "text") is not { } text)
        {
            return new AiReadResult.Failed(NotUnderstood);
        }

        using var fields = JsonDocument.Parse(text);
        return fields.RootElement.ValueKind == JsonValueKind.Object
            ? new AiReadResult.Read(ReadFields(fields.RootElement))
            : new AiReadResult.Failed(NotUnderstood);
    }

    private static InvoiceFields ReadFields(JsonElement fields) => new(
        FieldRules.CleanText(Text(fields, "supplierName"), FieldRules.SupplierNameMax),
        FieldRules.CleanText(Text(fields, "invoiceNumber"), FieldRules.InvoiceNumberMax),
        FieldRules.CleanDate(Text(fields, "invoiceDate")),
        FieldRules.CleanDate(Text(fields, "dueDate")),
        FieldRules.CleanCurrency(Text(fields, "currency")),
        [.. Objects(fields, "lineItems").Take(FieldRules.MaxLines).Select(ReadLine)],
        FieldRules.CleanMoney(Number(fields, "subtotal")),
        FieldRules.CleanMoney(Number(fields, "tax")),
        FieldRules.CleanMoney(Number(fields, "total")));

    private static LineFields ReadLine(JsonElement line) => new(
        FieldRules.CleanText(Text(line, "description"), FieldRules.DescriptionMax),
        FieldRules.CleanQuantity(Number(line, "quantity")),
        FieldRules.CleanUnitPrice(Number(line, "unitPrice")),
        FieldRules.CleanMoney(Number(line, "amount")));

    /// <summary>The objects in an array property. Empty when it is missing or not an array.</summary>
    private static IEnumerable<JsonElement> Objects(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var array) && array.ValueKind == JsonValueKind.Array
            ? array.EnumerateArray().Where(entry => entry.ValueKind == JsonValueKind.Object)
            : [];

    private static string? Text(JsonElement parent, string name)
    {
        if (!parent.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String)
        {
            return null;
        }

        try
        {
            return value.GetString();
        }
        catch (InvalidOperationException)
        {
            // Half of a two-part character, such as "\ud800", is not text.
            return null;
        }
    }

    private static decimal? Number(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var value)
        && value.ValueKind == JsonValueKind.Number
        && value.TryGetDecimal(out var number)
            ? number
            : null;
}
