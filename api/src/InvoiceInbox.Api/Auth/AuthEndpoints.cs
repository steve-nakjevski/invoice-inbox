using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using InvoiceInbox.Api.Data;
using InvoiceInbox.Api.Settings;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InvoiceInbox.Api.Auth;

public static class AuthEndpoints
{
    private const string LoginRateLimit = "login";
    private const string SessionStampClaim = "session-stamp";

    public static IServiceCollection AddCookieSignIn(this IServiceCollection services)
    {
        services.AddSingleton<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
        services.AddScoped<DemoUserSeeder>();

        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
        {
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            options.ExpireTimeSpan = TimeSpan.FromHours(8);
            options.SlidingExpiration = true;
            options.Events.OnValidatePrincipal = RejectOutdatedSessionAsync;
            options.Events.OnRedirectToLogin = context => Answer(context, StatusCodes.Status401Unauthorized);
            options.Events.OnRedirectToAccessDenied = context => Answer(context, StatusCodes.Status403Forbidden);
        });
        services.AddAuthorization();

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy(LoginRateLimit, context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = context.RequestServices.GetRequiredService<IOptions<AuthOptions>>().Value.LoginAttemptsPerMinute,
                    Window = TimeSpan.FromMinutes(1),
                }));
        });

        return services;
    }

    /// <summary>A group of endpoints for the signed-in user only. Every endpoint of the web app except sign-in belongs on one.</summary>
    public static RouteGroupBuilder MapSignedInGroup(this IEndpointRouteBuilder routes, string prefix)
    {
        var group = routes.MapGroup(prefix);
        group.RequireAuthorization();
        group.AddEndpointFilter<SameOriginFilter>();
        return group;
    }

    public static void MapAuthEndpoints(this IEndpointRouteBuilder routes)
    {
        // Checked when the e-mail is unknown, so that both kinds of failure take the same time.
        var hasher = routes.ServiceProvider.GetRequiredService<IPasswordHasher<AppUser>>();
        var nobody = new AppUser();
        nobody.PasswordHash = hasher.HashPassword(nobody, Guid.NewGuid().ToString());

        routes.MapPost("/api/auth/login", (LoginRequest login, AppDbContext db, HttpContext context, CancellationToken cancellation) =>
                LoginAsync(login, nobody, hasher, db, context, cancellation))
            .AddEndpointFilter<SameOriginFilter>()
            .RequireRateLimiting(LoginRateLimit);

        var signedIn = routes.MapSignedInGroup("/api/auth");
        signedIn.MapPost("/logout", async (HttpContext context) =>
        {
            await context.SignOutAsync();
            return TypedResults.NoContent();
        });
        signedIn.MapGet("/me", (ClaimsPrincipal user) => new { email = user.FindFirstValue(ClaimTypes.Email) });
    }

    private static async Task<IResult> LoginAsync(
        LoginRequest login, AppUser nobody, IPasswordHasher<AppUser> hasher, AppDbContext db, HttpContext context, CancellationToken cancellation)
    {
        var email = (login.Email ?? "").Trim().ToLowerInvariant();

        // PostgreSQL text cannot hold a NUL character and refuses the query, so such an e-mail is never looked up.
        var user = email.Contains('\0')
            ? null
            : await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Email.ToLower() == email, cancellation);

        var check = hasher.VerifyHashedPassword(user ?? nobody, (user ?? nobody).PasswordHash, login.Password ?? "");
        if (user is null || check == PasswordVerificationResult.Failed)
        {
            return TypedResults.Unauthorized();
        }

        var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
                new Claim(ClaimTypes.Email, user.Email),
                new Claim(SessionStampClaim, SessionStamp(user)),
            ],
            CookieAuthenticationDefaults.AuthenticationScheme);
        await context.SignInAsync(new ClaimsPrincipal(identity));
        return TypedResults.NoContent();
    }

    /// <summary>Ends a session when its user is gone or has another e-mail or password than at sign-in.</summary>
    private static async Task RejectOutdatedSessionAsync(CookieValidatePrincipalContext context)
    {
        var stamp = context.Principal?.FindFirstValue(SessionStampClaim);
        var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        var user = Guid.TryParse(context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            ? await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == id, context.HttpContext.RequestAborted)
            : null;

        if (user is null || stamp != SessionStamp(user))
        {
            context.RejectPrincipal();
        }
    }

    /// <summary>Changes with the e-mail and the password. The cookie carries this value, never the password hash itself.</summary>
    private static string SessionStamp(AppUser user) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{user.Email}\n{user.PasswordHash}")));

    private static Task Answer(RedirectContext<CookieAuthenticationOptions> context, int statusCode)
    {
        context.Response.StatusCode = statusCode;
        return Task.CompletedTask;
    }

    internal sealed record LoginRequest(string? Email, string? Password);
}
