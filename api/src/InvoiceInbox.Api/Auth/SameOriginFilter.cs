using Microsoft.AspNetCore.Antiforgery;

namespace InvoiceInbox.Api.Auth;

/// <summary>Refuses a request that changes something when the browser says it was sent from another site.</summary>
public sealed class SameOriginFilter(ICsrfProtection protection) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        // The framework's own check: GET, HEAD and OPTIONS pass, and so do clients that are not browsers.
        var result = await protection.ValidateAsync(context.HttpContext);
        return result.IsAllowed ? await next(context) : TypedResults.StatusCode(StatusCodes.Status403Forbidden);
    }
}
