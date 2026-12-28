using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvoiceInbox.Api.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvoiceInbox.Api.Tests;

public class AuthTests(ApiFactory factory)
{
    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Login_WithTheConfiguredPassword_Returns204_AndMeReturnsTheEmail()
    {
        using var client = factory.CreateClient();

        using var login = await LoginAsync(client, ApiFactory.DemoEmail, ApiFactory.DemoPassword);

        Assert.Equal(HttpStatusCode.NoContent, login.StatusCode);
        var cookie = Assert.Single(login.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        var me = await client.GetFromJsonAsync<JsonElement>("/api/auth/me", Cancellation);
        Assert.Equal(ApiFactory.DemoEmail, me.GetProperty("email").GetString());

        // Letter case and surrounding spaces in the e-mail do not matter.
        using var otherSpelling = await LoginAsync(client, $" {ApiFactory.DemoEmail.ToUpperInvariant()} ", ApiFactory.DemoPassword);
        Assert.Equal(HttpStatusCode.NoContent, otherSpelling.StatusCode);
    }

    [Fact]
    public async Task Login_WithAWrongPassword_Returns401_AndSetsNoCookie()
    {
        using var client = factory.CreateClient();

        using var login = await LoginAsync(client, ApiFactory.DemoEmail, "wrong-password");

        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.False(login.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task Login_WithAnUnknownEmail_Returns401()
    {
        using var client = factory.CreateClient();
        using var wrongPassword = await LoginAsync(client, ApiFactory.DemoEmail, "wrong-password");
        var wrongPasswordBody = await ReadProblemAsync(wrongPassword);

        await AssertAnsweredLikeAWrongPassword(new { email = "nobody@example.com", password = ApiFactory.DemoPassword });
        await AssertAnsweredLikeAWrongPassword(new { email = "a\0b", password = ApiFactory.DemoPassword });
        await AssertAnsweredLikeAWrongPassword(new { email = "", password = ApiFactory.DemoPassword });
        await AssertAnsweredLikeAWrongPassword(new { email = ApiFactory.DemoEmail, password = "" });
        await AssertAnsweredLikeAWrongPassword(new { password = ApiFactory.DemoPassword });
        await AssertAnsweredLikeAWrongPassword(new { email = ApiFactory.DemoEmail });

        async Task AssertAnsweredLikeAWrongPassword(object body)
        {
            using var login = await client.PostAsJsonAsync("/api/auth/login", body, Cancellation);

            Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
            Assert.False(login.Headers.Contains("Set-Cookie"));
            Assert.Equal(wrongPasswordBody, await ReadProblemAsync(login));
        }
    }

    [Fact]
    public async Task Me_WithoutACookie_Returns401_NotARedirect()
    {
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

        using var me = await client.GetAsync("/api/auth/me", Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
        Assert.Null(me.Headers.Location);
        await ReadProblemAsync(me);
    }

    [Fact]
    public async Task Logout_ThenMe_Returns401()
    {
        using var client = await factory.SignedInClientAsync();

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);
        using var me = await client.GetAsync("/api/auth/me", Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
    }

    [Fact]
    public async Task Start_Twice_KeepsOneDemoUser()
    {
        var database = factory.NewDatabase();

        await using (var first = HostWith(database))
        {
            Assert.Equal(1, await CountUsersAsync(first));
        }

        await using var second = HostWith(database);
        Assert.Equal(1, await CountUsersAsync(second));
    }

    [Fact]
    public async Task Start_WithAChangedDemoPassword_AcceptsTheNewOneOnly()
    {
        const string newEmail = "new-demo@example.com";
        const string newPassword = "test-password-2";
        var database = factory.NewDatabase();

        await using (var before = HostWith(database))
        {
            Assert.Equal(HttpStatusCode.NoContent, await LoginStatusAsync(before, ApiFactory.DemoEmail, ApiFactory.DemoPassword));
        }

        await using (var newPasswordOnly = HostWith(database, ("Demo:Password", newPassword)))
        {
            Assert.Equal(HttpStatusCode.Unauthorized, await LoginStatusAsync(newPasswordOnly, ApiFactory.DemoEmail, ApiFactory.DemoPassword));
            Assert.Equal(HttpStatusCode.NoContent, await LoginStatusAsync(newPasswordOnly, ApiFactory.DemoEmail, newPassword));
        }

        await using var newEmailToo = HostWith(database, ("Demo:Password", newPassword), ("Demo:Email", newEmail));
        Assert.Equal(HttpStatusCode.Unauthorized, await LoginStatusAsync(newEmailToo, ApiFactory.DemoEmail, newPassword));
        Assert.Equal(HttpStatusCode.NoContent, await LoginStatusAsync(newEmailToo, newEmail, newPassword));
        Assert.Equal(1, await CountUsersAsync(newEmailToo));
    }

    [Fact]
    public async Task Start_WithAChangedDemoPassword_EndsOldSessions() =>
        Assert.Equal(HttpStatusCode.Unauthorized, await MeStatusAfterRestartAsync(("Demo:Password", "test-password-2")));

    [Fact]
    public async Task Start_WithAChangedDemoEmail_EndsOldSessions() =>
        Assert.Equal(HttpStatusCode.Unauthorized, await MeStatusAfterRestartAsync(("Demo:Email", "new-demo@example.com")));

    // Also proves that the two hosts share their cookie keys, without which the two tests above would pass for the wrong reason.
    [Fact]
    public async Task Start_WithUnchangedSettings_KeepsSessions() =>
        Assert.Equal(HttpStatusCode.OK, await MeStatusAfterRestartAsync());

    [Fact]
    public async Task Me_WhenTheUserIsGone_Returns401()
    {
        await using var host = HostWith(factory.NewDatabase());
        var cookie = await SignInForCookieAsync(host);
        await using (var scope = host.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.ExecuteDeleteAsync(Cancellation);
        }

        Assert.Equal(HttpStatusCode.Unauthorized, await MeStatusAsync(host, cookie));
    }

    [Fact]
    public async Task UnexpectedError_Returns500_WithProblemDetailsOnly()
    {
        // The error is expected here, so keep its stack trace out of the test output.
        await using var host = HostWith(
            factory.NewDatabase(),
            ("environment", "Production"),
            ("Logging:LogLevel:Default", "None"),
            ("Logging:LogLevel:Microsoft.AspNetCore", "None"));
        using var client = host.CreateClient();
        await using (var scope = host.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database
                .ExecuteSqlRawAsync("DROP TABLE \"Users\"", Cancellation);
        }

        using var login = await LoginAsync(client, ApiFactory.DemoEmail, ApiFactory.DemoPassword);

        Assert.Equal(HttpStatusCode.InternalServerError, login.StatusCode);
        await ReadProblemAsync(login);
        Assert.DoesNotContain("Npgsql", await login.Content.ReadAsStringAsync(Cancellation));
    }

    [Fact]
    public async Task Login_SixthAttemptWithinAMinute_Returns429()
    {
        await using var host = HostWith(factory.NewDatabase(), ("Auth:LoginAttemptsPerMinute", "5"));
        using var client = host.CreateClient();

        for (var attempt = 1; attempt <= 5; attempt++)
        {
            using var allowed = await LoginAsync(client, ApiFactory.DemoEmail, "wrong-password");
            Assert.Equal(HttpStatusCode.Unauthorized, allowed.StatusCode);
        }

        using var sixth = await LoginAsync(client, ApiFactory.DemoEmail, ApiFactory.DemoPassword);
        Assert.Equal(HttpStatusCode.TooManyRequests, sixth.StatusCode);
        await ReadProblemAsync(sixth);

        // The limit is for sign-in only.
        using var me = await client.GetAsync("/api/auth/me", Cancellation);
        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
    }

    [Fact]
    public async Task UnsafeRequest_MarkedCrossSite_Returns403()
    {
        using var client = await factory.SignedInClientAsync();
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "cross-site");

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);
        using var login = await LoginAsync(client, ApiFactory.DemoEmail, ApiFactory.DemoPassword);
        using var me = await client.GetAsync("/api/auth/me", Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, logout.StatusCode);
        await ReadProblemAsync(logout);
        Assert.Equal(HttpStatusCode.Forbidden, login.StatusCode);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
    }

    [Fact]
    public async Task UnsafeRequest_MarkedSameOrigin_IsAllowed()
    {
        using var client = await factory.SignedInClientAsync();
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "same-origin");

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
    }

    [Fact]
    public async Task UnsafeRequest_WithoutSecFetchSite_ButAForeignOrigin_Returns403()
    {
        using var client = await factory.SignedInClientAsync();
        client.DefaultRequestHeaders.Add("Origin", "https://other-site.example");

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);
        using var me = await client.GetAsync("/api/auth/me", Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, logout.StatusCode);
        await ReadProblemAsync(logout);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
    }

    [Fact]
    public async Task UnsafeRequest_WithoutSecFetchSite_AndItsOwnOrigin_IsAllowed()
    {
        using var client = await factory.SignedInClientAsync();
        client.DefaultRequestHeaders.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
    }

    [Fact]
    public async Task UnsafeRequest_MarkedSameSite_Returns403()
    {
        using var client = await factory.SignedInClientAsync();
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "same-site");

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, logout.StatusCode);
    }

    [Fact]
    public async Task UnsafeRequest_WithNeitherHeader_IsAllowed()
    {
        using var client = await factory.SignedInClientAsync();

        using var logout = await client.PostAsync("/api/auth/logout", null, Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
    }

    /// <summary>A second host with its own database, so the user of the shared host is not touched.</summary>
    private WebApplicationFactory<Program> HostWith(string database, params (string Setting, string Value)[] settings) =>
        factory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("ConnectionStrings:Default", database);
            foreach (var (setting, value) in settings)
            {
                builder.UseSetting(setting, value);
            }
        });

    private static Task<HttpResponseMessage> LoginAsync(HttpClient client, string email, string password) =>
        client.PostAsJsonAsync("/api/auth/login", new { email, password }, Cancellation);

    private static async Task<HttpStatusCode> LoginStatusAsync(WebApplicationFactory<Program> host, string email, string password)
    {
        using var client = host.CreateClient();
        using var response = await LoginAsync(client, email, password);
        return response.StatusCode;
    }

    /// <summary>Signs in, starts a second host on the same database with the given settings and sends it the old cookie.</summary>
    private async Task<HttpStatusCode> MeStatusAfterRestartAsync(params (string Setting, string Value)[] settings)
    {
        var database = factory.NewDatabase();
        string cookie;
        await using (var before = HostWith(database))
        {
            cookie = await SignInForCookieAsync(before);
            Assert.Equal(HttpStatusCode.OK, await MeStatusAsync(before, cookie));
        }

        await using var after = HostWith(database, settings);
        return await MeStatusAsync(after, cookie);
    }

    private static async Task<string> SignInForCookieAsync(WebApplicationFactory<Program> host)
    {
        using var client = host.CreateClient();
        using var login = await LoginAsync(client, ApiFactory.DemoEmail, ApiFactory.DemoPassword);
        return Assert.Single(login.Headers.GetValues("Set-Cookie")).Split(';')[0];
    }

    private static async Task<HttpStatusCode> MeStatusAsync(WebApplicationFactory<Program> host, string cookie)
    {
        using var client = host.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        client.DefaultRequestHeaders.Add("Cookie", cookie);
        using var me = await client.GetAsync("/api/auth/me", Cancellation);
        return me.StatusCode;
    }

    private static async Task<int> CountUsersAsync(WebApplicationFactory<Program> host)
    {
        await using var scope = host.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.CountAsync(Cancellation);
    }

    /// <summary>Checks that the body is problem details and returns it without the trace id, which differs per request.</summary>
    private static async Task<(string? Type, string? Title, int? Status, string? Detail)> ReadProblemAsync(HttpResponseMessage response)
    {
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>(Cancellation);
        Assert.NotNull(problem);
        Assert.Equal((int)response.StatusCode, problem.Status);
        return (problem.Type, problem.Title, problem.Status, problem.Detail);
    }
}
