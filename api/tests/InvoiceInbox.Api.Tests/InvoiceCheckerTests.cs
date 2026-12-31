using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using InvoiceInbox.Api.Invoices;

namespace InvoiceInbox.Api.Tests;

public class InvoiceCheckerTests
{
    // A mistyped or forgotten key in the case file must fail, not be read as an empty value.
    private static readonly JsonSerializerOptions CaseFileOptions = new(JsonSerializerOptions.Web)
    {
        RespectRequiredConstructorParameters = true,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false) },
    };

    private static readonly IReadOnlyList<CheckCase> Cases = JsonSerializer.Deserialize<List<CheckCase>>(
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "check-cases.json")), CaseFileOptions)!;

    public static TheoryData<string> CaseNames => new(Cases.Select(c => c.Name));

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void Check_FindsTheExpectedProblems(string name)
    {
        var testCase = Cases.Single(c => c.Name == name);

        var problems = InvoiceChecker.Check(testCase.Fields, testCase.Context);

        Assert.Equal(InAnyOrder(testCase.Expect), InAnyOrder(problems));
    }

    [Fact]
    public void CaseFile_HasAtLeastThirtyFiveCases() => Assert.True(Cases.Count >= 35, $"Only {Cases.Count} cases.");

    [Fact]
    public void Check_PrintsAmountsWithCommasAndADot_UnderAGermanCulture()
    {
        var fields = new InvoiceFields("Blue Harbor Supplies", "BH-1001", new DateOnly(2026, 11, 2), null, "EUR",
            [new LineFields("Copy paper", 3m, 416.5m, 1250.5m)], Subtotal: 1250.5m, Tax: null, Total: 1300.5m);
        var culture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = new CultureInfo("de-DE");

            var problems = InvoiceChecker.Check(fields, new CheckContext(true, false, false));

            Assert.Equal(
                [
                    "Quantity × unit price is 1,249.50, but the amount says 1,250.50.",
                    "Subtotal plus tax is 1,250.50, but the total says 1,300.50.",
                ],
                problems.Select(p => p.Message).Order(StringComparer.Ordinal));
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }
    }

    [Theory]
    [InlineData(1, "3.35", "1.65")]
    [InlineData(-1, "-3.35", "1.65")]
    public void Check_RoundsAmountsHalfAwayFromZero_AndTakesTheDifferenceOfTheRoundedOnes(int sign, string shown, string difference)
    {
        // 3 × 1.115 is 3.345.
        var amount = 5m * sign;
        var fields = new InvoiceFields("Blue Harbor Supplies", "BH-1001", new DateOnly(2026, 11, 2), null, "EUR",
            [new LineFields("Copy paper", 3m * sign, 1.115m, amount)], Subtotal: null, Tax: null, Total: amount);

        var problem = Assert.Single(InvoiceChecker.Check(fields, new CheckContext(true, false, false)));

        Assert.Equal(
            new ProblemSum(decimal.Parse(shown, CultureInfo.InvariantCulture), amount, decimal.Parse(difference, CultureInfo.InvariantCulture)),
            problem.Sum);
        Assert.StartsWith($"Quantity × unit price is {shown}, ", problem.Message, StringComparison.Ordinal);
    }

    private static IEnumerable<Problem> InAnyOrder(IEnumerable<Problem> problems) =>
        problems.OrderBy(p => p.Message, StringComparer.Ordinal).ThenBy(p => p.Field, StringComparer.Ordinal);

    private sealed record CheckCase(string Name, InvoiceFields Fields, CheckContext Context, IReadOnlyList<Problem> Expect);
}
