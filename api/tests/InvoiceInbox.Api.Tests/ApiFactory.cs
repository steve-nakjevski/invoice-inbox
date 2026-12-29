using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Ingest;
using InvoiceInbox.Api.Tests;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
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
    public const string SharedKey = "test-shared-key-0123456789-0123456789";

    /// <summary>Reads answers the way the API writes them.</summary>
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly PostgreSqlContainer _database = new PostgreSqlBuilder("postgres:18").Build();
    private readonly DirectoryInfo _storage = Directory.CreateTempSubdirectory("invoice-inbox-tests-");

    public FakeInvoiceReader Reader { get; } = new();

    public TestClock Clock { get; } = new();

    public string StorageFolder => _storage.FullName;

    public async ValueTask InitializeAsync()
    {
        await _database.StartAsync(TestContext.Current.CancellationToken);
    }

    /// <summary>A small but real PDF.</summary>
    public static byte[] TinyPdf() => Encoding.ASCII.GetBytes(
        "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

    /// <summary>A client that is signed in as the demo user and keeps its cookie.</summary>
    public Task<HttpClient> SignedInClientAsync() => SignedInClientAsync(this);

    public static async Task<HttpClient> SignedInClientAsync(WebApplicationFactory<Program> host)
    {
        var client = host.CreateClient();
        using var login = await client.PostAsJsonAsync(
            "/api/auth/login", new { email = DemoEmail, password = DemoPassword }, TestContext.Current.CancellationToken);
        login.EnsureSuccessStatusCode();
        return client;
    }

    /// <summary>A client that sends the shared key, as the workflow that reads invoices does.</summary>
    public HttpClient ReaderClient() => ReaderClient(this);

    public static HttpClient ReaderClient(WebApplicationFactory<Program> host)
    {
        var client = host.CreateClient();
        client.DefaultRequestHeaders.Add("X-Api-Key", SharedKey);
        return client;
    }

    /// <summary>A second host with other settings. It shares the database, the reader and the clock.</summary>
    public WebApplicationFactory<Program> HostWith(params (string Setting, string Value)[] settings) =>
        WithWebHostBuilder(builder =>
        {
            foreach (var (setting, value) in settings)
            {
                builder.UseSetting(setting, value);
            }
        });

    /// <summary>Deletes all invoices and files and puts the reader and the clock back.</summary>
    public async Task ResetAsync()
    {
        await using (var scope = Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Invoices
                .ExecuteDeleteAsync(TestContext.Current.CancellationToken);
        }

        foreach (var file in _storage.EnumerateFiles())
        {
            file.Delete();
        }

        Reader.Reset();
        Clock.Reset();
    }

    /// <summary>Connection string of a new database in the same container. The host that uses it creates it when it starts.</summary>
    public string NewDatabase() =>
        new NpgsqlConnectionStringBuilder(_database.GetConnectionString()) { Database = $"test_{Guid.NewGuid():N}" }.ConnectionString;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("Logging:LogLevel:Default", "Warning");
        // The test server has no request size limit to set, and says so at every upload.
        builder.UseSetting("Logging:LogLevel:Microsoft.AspNetCore.Routing.EndpointRoutingMiddleware", "Error");
        builder.UseSetting("ConnectionStrings:Default", _database.GetConnectionString());
        builder.UseSetting("Demo:Email", DemoEmail);
        builder.UseSetting("Demo:Password", DemoPassword);
        builder.UseSetting("Auth:LoginAttemptsPerMinute", "1000");
        builder.UseSetting("Ingest:SharedKey", SharedKey);
        builder.UseSetting("Ingest:WebhookUrl", "http://reader.invalid/webhook");
        builder.UseSetting("Ai:Model", "test-model");
        builder.UseSetting("Storage:Folder", _storage.FullName);
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IInvoiceReader>();
            services.AddSingleton<IInvoiceReader>(Reader);
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(Clock);
        });
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await _database.DisposeAsync();
        _storage.Delete(recursive: true);
    }
}

/// <summary>Stands in for the invoice reader and remembers what it was given.</summary>
public sealed class FakeInvoiceReader : IInvoiceReader
{
    public bool Reachable { get; set; } = true;

    public List<(Guid Id, string FileName, byte[] Bytes)> Sent { get; } = [];

    /// <summary>Runs while the API waits for the reader.</summary>
    public Func<Guid, Task>? WhileSending { get; set; }

    public async Task<bool> SendAsync(Guid invoiceId, string fileName, Stream pdf, CancellationToken ct)
    {
        using var copy = new MemoryStream();
        await pdf.CopyToAsync(copy, ct);
        Sent.Add((invoiceId, fileName, copy.ToArray()));

        if (WhileSending is not null)
        {
            await WhileSending(invoiceId);
        }

        return Reachable;
    }

    public void Reset()
    {
        Reachable = true;
        WhileSending = null;
        Sent.Clear();
    }
}

/// <summary>The real time, moved forward when a test asks for it.</summary>
public sealed class TestClock : TimeProvider
{
    private TimeSpan _offset;

    public override DateTimeOffset GetUtcNow() => base.GetUtcNow() + _offset;

    public void Advance(TimeSpan by) => _offset += by;

    public void Reset() => _offset = TimeSpan.Zero;
}
