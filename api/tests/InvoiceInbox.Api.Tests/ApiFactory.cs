using InvoiceInbox.Api.Tests;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Testcontainers.PostgreSql;
using Xunit.Sdk;
using Xunit.v3;

[assembly: AssemblyFixture(typeof(ApiFactory))]
[assembly: Parallelization(Mode = ParallelMode.None)]

namespace InvoiceInbox.Api.Tests;

/// <summary>Runs the API with test settings and a PostgreSQL container. All test classes share one instance.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly PostgreSqlContainer _database = new PostgreSqlBuilder("postgres:18").Build();
    private readonly DirectoryInfo _storage = Directory.CreateTempSubdirectory("invoice-inbox-tests-");

    public async ValueTask InitializeAsync()
    {
        await _database.StartAsync(TestContext.Current.CancellationToken);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:Default", _database.GetConnectionString());
        builder.UseSetting("Demo:Password", "test-password-1");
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
