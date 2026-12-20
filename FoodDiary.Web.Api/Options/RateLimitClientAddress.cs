using System.Net;
using Microsoft.Extensions.Primitives;
using IPNetwork = System.Net.IPNetwork;

namespace FoodDiary.Web.Api.Options;

internal static class RateLimitClientAddress {
    // Source: https://www.cloudflare.com/ips-v4/ and https://www.cloudflare.com/ips-v6/
    // Keep this list local, so throttling never depends on a network lookup.
    private static readonly IPNetwork[] CloudflareNetworks = [
        IPNetwork.Parse("173.245.48.0/20"),
        IPNetwork.Parse("103.21.244.0/22"),
        IPNetwork.Parse("103.22.200.0/22"),
        IPNetwork.Parse("103.31.4.0/22"),
        IPNetwork.Parse("141.101.64.0/18"),
        IPNetwork.Parse("108.162.192.0/18"),
        IPNetwork.Parse("190.93.240.0/20"),
        IPNetwork.Parse("188.114.96.0/20"),
        IPNetwork.Parse("197.234.240.0/22"),
        IPNetwork.Parse("198.41.128.0/17"),
        IPNetwork.Parse("162.158.0.0/15"),
        IPNetwork.Parse("104.16.0.0/13"),
        IPNetwork.Parse("104.24.0.0/14"),
        IPNetwork.Parse("172.64.0.0/13"),
        IPNetwork.Parse("131.0.72.0/22"),
        IPNetwork.Parse("2400:cb00::/32"),
        IPNetwork.Parse("2606:4700::/32"),
        IPNetwork.Parse("2803:f800::/32"),
        IPNetwork.Parse("2405:b500::/32"),
        IPNetwork.Parse("2405:8100::/32"),
        IPNetwork.Parse("2a06:98c0::/29"),
        IPNetwork.Parse("2c0f:f248::/32"),
    ];

    public static IPAddress? Resolve(HttpContext context) {
        // UseForwardedHeaders has already established the peer seen by our trusted proxy.
        // Keep this override local to throttling. It must never grant webhook access.
        IPAddress? peer = Normalize(context.Connection.RemoteIpAddress);
        if (peer is null ||
            !context.Request.Headers.TryGetValue("CF-Connecting-IP", out StringValues values) ||
            values.Count != 1 || values[0] is not { Length: > 0 and <= 45 } value ||
            !IsCloudflarePeer(peer)) {
            return peer;
        }

        // TryParse also accepts abbreviated IPv4, scoped IPv6 and bracketed endpoints.
        if (value.Contains('%', StringComparison.Ordinal) || value.Contains('[', StringComparison.Ordinal) ||
            !IPAddress.TryParse(value, out IPAddress? visitor) ||
            (!value.Contains(':', StringComparison.Ordinal) && !string.Equals(value, visitor.ToString(), StringComparison.Ordinal))) {
            return peer;
        }

        return Normalize(visitor);
    }

    private static bool IsCloudflarePeer(IPAddress peer) {
        foreach (IPNetwork network in CloudflareNetworks) {
            if (network.Contains(peer)) {
                return true;
            }
        }

        return false;
    }

    private static IPAddress? Normalize(IPAddress? address) =>
        address?.IsIPv4MappedToIPv6 == true ? address.MapToIPv4() : address;
}
