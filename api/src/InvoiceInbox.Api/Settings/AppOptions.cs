using System.ComponentModel.DataAnnotations;

namespace InvoiceInbox.Api.Settings;

// The API checks these settings when it starts. Every message says which setting to change and what it must be.

public sealed class DemoUserOptions
{
    private const string PasswordRule = "Set Demo:Password (DEMO_USER_PASSWORD in .env). It must be at least 8 characters.";
    private const string EmailRule = "Set Demo:Email (DEMO_USER_EMAIL in .env). It must be an e-mail address.";

    [Required(ErrorMessage = EmailRule)]
    [EmailAddress(ErrorMessage = EmailRule)]
    public string Email { get; set; } = "";

    [Required(ErrorMessage = PasswordRule)]
    [MinLength(8, ErrorMessage = PasswordRule)]
    public string Password { get; set; } = "";
}

public sealed class AuthOptions
{
    [Range(1, int.MaxValue, ErrorMessage = "Set Auth:LoginAttemptsPerMinute. It must be 1 or more.")]
    public int LoginAttemptsPerMinute { get; set; }
}

public sealed class IngestOptions
{
    private const string SharedKeyRule = "Set Ingest:SharedKey (READER_SHARED_KEY in .env). It must be at least 32 characters.";

    [Required(ErrorMessage = SharedKeyRule)]
    [MinLength(32, ErrorMessage = SharedKeyRule)]
    public string SharedKey { get; set; } = "";

    [HttpAddress(ErrorMessage = "Set Ingest:WebhookUrl (N8N_WEBHOOK_URL in .env). It must be a full http or https address.")]
    public string WebhookUrl { get; set; } = "";

    /// <summary>The address n8n uses to call this API.</summary>
    [HttpAddress(AllowPath = false, ErrorMessage = "Set Ingest:AppUrlForReader (APP_URL_FOR_N8N in .env). It must be a full http or https address without a path.")]
    public string AppUrlForReader { get; set; } = "";

    [Range(1, int.MaxValue, ErrorMessage = "Set Ingest:TimeoutSeconds. It must be 1 or more.")]
    public int TimeoutSeconds { get; set; }

    [Range(1, int.MaxValue, ErrorMessage = "Set Ingest:StaleAfterMinutes. It must be 1 or more.")]
    public int StaleAfterMinutes { get; set; }

    /// <summary>Optional.</summary>
    public string? CaptureFolder { get; set; }
}

public sealed class AiOptions
{
    [Required(ErrorMessage = "Set Ai:Model (AI_MODEL in .env). It must be the name of a model.")]
    public string Model { get; set; } = "";
}

public sealed class StorageOptions
{
    [Required(ErrorMessage = "Set Storage:Folder. It must be the folder where invoice files are kept.")]
    public string Folder { get; set; } = "";

    [Range(1, 15, ErrorMessage = "Set Storage:MaxUploadMb (UPLOAD_MAX_MB in .env). It must be from 1 to 15.")]
    public int MaxUploadMb { get; set; }
}

/// <summary>Accepts an absolute http or https address. An empty value is not valid.</summary>
[AttributeUsage(AttributeTargets.Property)]
public sealed class HttpAddressAttribute : ValidationAttribute
{
    /// <summary>When false, nothing may follow the host and port except a single "/".</summary>
    public bool AllowPath { get; set; } = true;

    public override bool IsValid(object? value) =>
        Uri.TryCreate(value as string, UriKind.Absolute, out var address)
        && (address.Scheme == Uri.UriSchemeHttp || address.Scheme == Uri.UriSchemeHttps)
        && (AllowPath || (address.AbsolutePath == "/" && address.Query == "" && address.Fragment == ""));
}
