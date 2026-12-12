using System.Security.Claims;
using FoodDiary.Presentation.Api.Extensions;

namespace FoodDiary.Presentation.Api.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserExtensionsTests {
    [Theory]
    [InlineData(ClaimTypes.NameIdentifier)]
    [InlineData("nameid")]
    [InlineData("sub")]
    public void GetUserGuid_WithSupportedClaim_ReturnsGuid(string claimType) {
        var expected = Guid.NewGuid();
        ClaimsPrincipal user = CreateUser(new Claim(claimType, expected.ToString()));

        Guid? result = user.GetUserGuid();

        Assert.Equal(expected, result);
    }

    [Theory]
    [InlineData(ClaimTypes.NameIdentifier, "nameid")]
    [InlineData("nameid", "sub")]
    public void GetUserGuid_WithConflictingClaims_PrefersHigherPriorityClaim(string preferred, string fallback) {
        var expected = Guid.NewGuid();
        ClaimsPrincipal user = CreateUser(
            new Claim(fallback, Guid.NewGuid().ToString()),
            new Claim(preferred, expected.ToString()));

        Guid? result = user.GetUserGuid();

        Assert.Equal(expected, result);
    }

    [Theory]
    [InlineData(ClaimTypes.Email, "user@example.com")]
    [InlineData(ClaimTypes.NameIdentifier, "00000000-0000-0000-0000-000000000000")]
    [InlineData(ClaimTypes.NameIdentifier, "not-a-guid")]
    public void GetUserGuid_WithUnsupportedOrInvalidClaim_ReturnsNull(string claimType, string value) {
        ClaimsPrincipal user = CreateUser(new Claim(claimType, value));

        Guid? result = user.GetUserGuid();

        Assert.Null(result);
    }

    private static ClaimsPrincipal CreateUser(params Claim[] claims) =>
        new(new ClaimsIdentity(claims, "test"));
}
