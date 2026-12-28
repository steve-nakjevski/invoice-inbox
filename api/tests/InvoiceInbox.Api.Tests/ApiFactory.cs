using System.Net.Http.Json;
using InvoiceInbox.Api.Tests;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Npgsql;
using Testcontainers.PostgreSql;
using Xunit.Sdk;
using Xunit.v3;

[assembly: AssemblyFixture(typeof(ApiFactory))]
[assembly: Parallelization(Mode = ParallelMode.None)]

namespace InvoiceInbox.Api.Tests;

/// <summary>Runs the API with test settings and a PostgreSQL container. All test classes share one instance.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string DemoEmail = "demo@example.com";
    public const string DemoPassword = "test-password-1";

    private readonly PostgreSqlContainer _database = new PostgreSqlBuilder("postgres:18").Build();
    private readonly DirectoryInfo _storage = Directory.CreateTempSubdirectory("invoice-inbox-tests-");

    public async ValueTask InitializeAsync()
    {
        await _database.StartAsync(TestContext.Current.CancellationToken);
    }

    /// <summary>A client that is signed in as the demo user and keeps its cookie.</summary>
    public async Task<HttpClient> SignedInClientAsync()
    {
        var client = CreateClient();
        using var login = await client.PostAsJsonAsync(
            "/api/auth/login", new { email = DemoEmail, password = DemoPassword }, TestContext.Current.CancellationToken);
        login.EnsureSuccessStatusCode();
        return client;
    }

    /// <summary>Connection string of a new database in the same container. The host that uses it creates it when it starts.</summary>
    public string NewDatabase() =>
        new NpgsqlConnectionStringBuilder(_database.GetConnectionString()) { Database = $"test_{Guid.NewGuid():N}" }.ConnectionString;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("Logging:LogLevel:Default", "Warning");
        builder.UseSetting("ConnectionStrings:Default", _database.GetConnectionString());
        builder.UseSetting("Demo:Email", DemoEmail);
        builder.UseSetting("Demo:Password", DemoPassword);
        builder.UseSetting("Auth:LoginAttemptsPerMinute", "1000");
        builder.UseSetting("Ingest:SharedKey", new string('k', 40));
        builder.UseSetting("Ingest:WebhookUrl", "http://reader.invalid/webhook");
        builder.UseSetting("Ai:Model", "test-model");
        builder.UseSetting("Storage:Folder", _storage.FullName);
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await _database.DisposeAsync();
        _storage.Delete(recursive: true);
    }
}
