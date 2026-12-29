using System.Collections.Concurrent;
using System.Net;
using InvoiceInbox.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace InvoiceInbox.Api.Tests;

/// <summary>A body sent without saying how long it is.</summary>
internal sealed class UnannouncedContent(byte[] bytes) : HttpContent
{
    protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
        stream.WriteAsync(bytes).AsTask();

    protected override bool TryComputeLength(out long length)
    {
        length = 0;
        return false;
    }
}

/// <summary>Makes saves of invoices wait until the given number of them have arrived.</summary>
internal sealed class SaveTogether(int count) : SaveChangesInterceptor
{
    private readonly TaskCompletionSource _all = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private int _arrived;

    public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        if (eventData.Context!.ChangeTracker.Entries<Invoice>().Any(e => e.State == EntityState.Modified))
        {
            if (Interlocked.Increment(ref _arrived) == count)
            {
                _all.SetResult();
            }

            await _all.Task.WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
        }

        return result;
    }
}

/// <summary>What was logged: the text as it would be written, and the exception that came with it.</summary>
internal sealed record LogEntry(LogLevel Level, string Text, Exception? Exception);

/// <summary>Keeps everything that is logged, with its named values.</summary>
internal sealed class ListLogger : ILoggerProvider, ILogger
{
    private readonly ConcurrentQueue<KeyValuePair<string, object?>> _values = new();
    private readonly ConcurrentQueue<LogEntry> _entries = new();

    public IEnumerable<LogEntry> Entries => _entries;

    public IEnumerable<object?> ValuesNamed(string name) => _values.Where(v => v.Key == name).Select(v => v.Value);

    public ILogger CreateLogger(string categoryName) => this;

    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(
        LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
    {
        _entries.Enqueue(new LogEntry(logLevel, formatter(state, exception), exception));
        if (state is IEnumerable<KeyValuePair<string, object?>> values)
        {
            foreach (var value in values)
            {
                _values.Enqueue(value);
            }
        }
    }

    public void Dispose()
    {
    }
}

/// <summary>Changes the invoice elsewhere just before it is saved, so that this save loses the race.</summary>
internal sealed class SomeoneElseSavesFirst(ApiFactory factory) : SaveChangesInterceptor
{
    public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        foreach (var entry in eventData.Context!.ChangeTracker.Entries<Invoice>().Where(e => e.State == EntityState.Modified))
        {
            await using var scope = factory.Services.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Invoices
                .Where(i => i.Id == entry.Entity.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(i => i.UpdatedAt, i => i.UpdatedAt.AddSeconds(1)), cancellationToken);
        }

        return result;
    }
}
