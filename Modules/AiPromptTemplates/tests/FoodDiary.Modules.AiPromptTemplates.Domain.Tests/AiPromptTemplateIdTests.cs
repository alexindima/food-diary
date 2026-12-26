using FoodDiary.Modules.AiPromptTemplates.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.AiPromptTemplates.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class AiPromptTemplateIdTests {
    [Fact]
    public void AiPromptTemplateId_PreservesValueAcrossConversionsAndFormatting() {
        var value = Guid.Parse("12345678-1234-1234-1234-1234567890ab");
        var id = (AiPromptTemplateId)value;
        Guid roundTrip = id;

        Assert.Multiple(
            () => Assert.Equal(value, roundTrip),
            () => Assert.Equal(value, id.Value),
            () => Assert.Equal(value.ToString(), id.ToString()),
            () => Assert.Equal(Guid.Empty, AiPromptTemplateId.Empty.Value));
    }
    [Fact]
    public void AiPromptTemplateId_CopyPreservesOriginalAndRebindsValue() {
        var originalValue = Guid.Parse("12345678-1234-5678-9abc-def012345678");
        var replacementValue = Guid.Parse("87654321-4321-8765-cba9-876543210fed");
        var original = new AiPromptTemplateId(originalValue);
        AiPromptTemplateId copied = original with { Value = replacementValue };
        var expected = new AiPromptTemplateId(replacementValue);

        Assert.Multiple(
            () => Assert.Equal(originalValue, original.Value),
            () => Assert.Equal(replacementValue, copied.Value),
            () => Assert.Equal(expected, copied),
            () => Assert.Equal(expected.GetHashCode(), copied.GetHashCode()),
            () => Assert.NotEqual(original, copied));
    }
}
