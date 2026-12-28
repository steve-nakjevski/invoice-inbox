namespace InvoiceInbox.Api.Data;

public sealed class AppUser
{
    public Guid Id { get; set; }

    public string Email { get; set; } = "";

    public string PasswordHash { get; set; } = "";

    /// <summary>UTC.</summary>
    public DateTime CreatedAt { get; set; }
}
