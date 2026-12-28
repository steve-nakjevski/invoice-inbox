using System.Text.Json;
using System.Text.Json.Serialization;
using InvoiceInbox.Api.Auth;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Ingest;
using InvoiceInbox.Api.Invoices;
using InvoiceInbox.Api.Settings;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOptions<DemoUserOptions>().BindConfiguration("Demo").ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<AuthOptions>().BindConfiguration("Auth").ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<IngestOptions>().BindConfiguration("Ingest").ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<AiOptions>().BindConfiguration("Ai").ValidateDataAnnotations().ValidateOnStart();
builder.Services.AddOptions<StorageOptions>().BindConfiguration("Storage").ValidateDataAnnotations().ValidateOnStart();

builder.Services.AddDbContext<AppDbContext>((services, options) =>
    options.UseNpgsql(services.GetRequiredService<IConfiguration>().GetConnectionString("Default")));
builder.Services.AddCookieSignIn();
// No default scheme: only the endpoints that ask for the reader's key look at it.
builder.Services.AddAuthentication()
    .AddScheme<AuthenticationSchemeOptions, ReaderKeyHandler>(ReaderKeyHandler.SchemeName, null);
builder.Services.AddSingleton<IFileStore, FileStore>();
// A redirect is not followed: it would take the shared key to another address, and could end in a success without the file.
builder.Services.AddHttpClient<IInvoiceReader, N8nInvoiceReader>()
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
builder.Services.AddScoped<InvoiceService>();

// Validation errors name a field as the JSON does, for example lines[0].description. The framework uses the C# names.
builder.Services.AddProblemDetails(options => options.CustomizeProblemDetails = context =>
{
    if (context.ProblemDetails is HttpValidationProblemDetails invalid)
    {
        invalid.Errors = invalid.Errors.ToDictionary(
            error => string.Join('.', error.Key.Split('.').Select(JsonNamingPolicy.CamelCase.ConvertName)),
            error => error.Value);
    }
});
builder.Services.AddValidation();
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)));

var app = builder.Build();

// Unexpected errors are answered with problem details. In development the built-in error page shows the details instead.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler();
}

// Gives error answers without a body, such as 401, a problem details body.
app.UseStatusCodePages();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/api/health", () => new { status = "ok" });
app.MapAuthEndpoints();
app.MapInvoiceEndpoints();
app.MapIngestEndpoints();

// Wrong settings must stop the start before the database is touched.
await app.Services.GetRequiredService<IAsyncStartupValidator>().ValidateAsync();
await using (var scope = app.Services.CreateAsyncScope())
{
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
    await scope.ServiceProvider.GetRequiredService<DemoUserSeeder>().RunAsync();
}

app.Run();
