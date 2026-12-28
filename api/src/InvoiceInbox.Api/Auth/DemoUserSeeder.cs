using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Settings;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Auth;

/// <summary>Makes the one demo user match the settings. The settings always win over what is in the database.</summary>
public sealed class DemoUserSeeder(AppDbContext db, IPasswordHasher<AppUser> hasher, IOptions<DemoUserOptions> options)
{
    public async Task RunAsync()
    {
        var user = await db.Users.SingleOrDefaultAsync();
        if (user is null)
        {
            user = new AppUser { CreatedAt = DateTime.UtcNow };
            db.Users.Add(user);
        }

        user.Email = options.Value.Email.Trim();

        // A new hash ends all sessions, so an unchanged password keeps the hash it has.
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, options.Value.Password) != PasswordVerificationResult.Success)
        {
            user.PasswordHash = hasher.HashPassword(user, options.Value.Password);
        }

        await db.SaveChangesAsync();
    }
}
