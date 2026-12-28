using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Tests;

public class StartupTests(ApiFactory factory)
{
    [Fact]
    public async Task Health_ReturnsOk()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync("/api/health", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(TestContext.Current.CancellationToken);
        Assert.Equal("ok", body.GetProperty("status").GetString());
    }

    [Fact]
    public void Start_WithoutDemoPassword_FailsNamingTheSetting() =>
        AssertStartFailsNaming("Demo:Password", "");

    [Fact]
    public void Start_WithSharedKeyShorterThan32_FailsNamingTheSetting() =>
        AssertStartFailsNaming("Ingest:SharedKey", new string('k', 31));

    [Fact]
    public void Start_WithUploadLimitOf16_FailsNamingTheSetting() =>
        AssertStartFailsNaming("Storage:MaxUploadMb", "16");

    [Fact]
    public void Start_WithWebhookUrlThatIsNotHttp_FailsNamingTheSetting() =>
        AssertStartFailsNaming("Ingest:WebhookUrl", "ftp://x");

    [Fact]
    public void Start_WithAppUrlForReaderThatIsNotHttp_FailsNamingTheSetting()
    {
        AssertStartFailsNaming("Ingest:AppUrlForReader", "ftp://x");
        AssertStartFailsNaming("Ingest:AppUrlForReader", "http://x:8080/some/path");
    }

    // The largest value would pass the start and then break every use of the reader.
    [Theory]
    [InlineData("0")]
    [InlineData("121")]
    [InlineData("3000000")]
    public void Start_WithATimeoutOutsideItsRange_FailsNamingTheSetting(string seconds) =>
        AssertStartFailsNaming("Ingest:TimeoutSeconds", seconds);

    private void AssertStartFailsNaming(string setting, string invalidValue)
    {
        using var misconfigured = factory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting(setting, invalidValue);
            // The failed start is expected here, so keep its stack trace out of the test output.
            builder.UseSetting("Logging:LogLevel:Microsoft.Extensions.Hosting.Internal.Host", "None");
        });

        var error = Assert.Throws<OptionsValidationException>(() => misconfigured.CreateClient());

        Assert.Contains(setting, error.Message);
    }
}
