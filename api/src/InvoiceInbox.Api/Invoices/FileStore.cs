using InvoiceInbox.Api.Settings;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Invoices;

/// <summary>Keeps the invoice files under names of its own.</summary>
public interface IFileStore
{
    /// <returns>The name under which the content was stored.</returns>
    Task<string> SaveAsync(Stream content, CancellationToken ct);

    Stream OpenRead(string storedName);

    void Delete(string storedName);
}

public sealed class FileStore(IOptions<StorageOptions> options) : IFileStore
{
    private readonly string _folder = options.Value.Folder;

    public async Task<string> SaveAsync(Stream content, CancellationToken ct)
    {
        Directory.CreateDirectory(_folder);
        var name = Guid.NewGuid().ToString("N");
        var path = PathOf(name);
        try
        {
            await using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
            await content.CopyToAsync(file, ct);
        }
        catch
        {
            File.Delete(path);
            throw;
        }

        return name;
    }

    public Stream OpenRead(string storedName) => File.OpenRead(PathOf(storedName));

    public void Delete(string storedName) => File.Delete(PathOf(storedName));

    // Only a name of the kind made above may become part of a path.
    private string PathOf(string storedName) =>
        Guid.TryParseExact(storedName, "N", out var id) && id.ToString("N") == storedName
            ? Path.Combine(_folder, storedName)
            : throw new ArgumentException("Not a name of a stored file.", nameof(storedName));
}

public static class PdfSniffer
{
    /// <summary>A PDF must have its header within this many bytes from the start.</summary>
    public const int SearchLength = 1024;

    public static bool LooksLikePdf(ReadOnlySpan<byte> firstBytes) =>
        firstBytes[..Math.Min(firstBytes.Length, SearchLength)].IndexOf("%PDF-"u8) >= 0;
}
