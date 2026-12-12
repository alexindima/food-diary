namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

[AttributeUsage(AttributeTargets.Method, AllowMultiple = true)]
[ExcludeFromCodeCoverage]
internal sealed class WriteGuaranteeAttribute(string commandName) : Attribute {
    public string CommandName { get; } = commandName;
}
