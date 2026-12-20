using Microsoft.AspNetCore.Authorization;

namespace FoodDiary.Presentation.Api.Authorization;

/// <summary>Requires feature access in addition to the endpoint's normal authorization policies.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true, Inherited = true)]
public sealed class RequireFeatureAttribute(string key) : AuthorizeAttribute, IAuthorizationRequirement, IAuthorizationRequirementData {
    public string Key { get; } = key;

    public IEnumerable<IAuthorizationRequirement> GetRequirements() {
        yield return this;
    }
}
