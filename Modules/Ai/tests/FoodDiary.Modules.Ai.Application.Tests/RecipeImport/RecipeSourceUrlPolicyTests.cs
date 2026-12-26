using FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;

namespace FoodDiary.Modules.Ai.Application.Tests.RecipeImport;

[ExcludeFromCodeCoverage]
public sealed class RecipeSourceUrlPolicyTests {
    [Theory]
    [InlineData("https://example.org/recipe?serves=2#steps", "https://example.org/recipe?serves=2", "https://example.org/recipe?serves=2#steps")]
    [InlineData("  https://INSTAGRAM.com:443/reel/oats/?tracking=1#media  ", "https://instagram.com/reel/oats/", "https://instagram.com/reel/oats/")]
    [InlineData("https://instagram.com.example.org/?x=1", "https://instagram.com.example.org/?x=1", "https://instagram.com.example.org/?x=1")]
    public void Normalization_PreservesQueryAndFragmentAccordingToPurpose(string source, string attribution, string download) {
        Assert.True(RecipeSourceUrlPolicy.TryNormalizeForAttribution(source, out Uri? displayUrl));
        Assert.True(RecipeSourceUrlPolicy.TryNormalizeForDownload(source, out Uri? downloadUrl));

        Assert.Equal(attribution, displayUrl!.AbsoluteUri);
        Assert.Equal(download, downloadUrl!.AbsoluteUri);
    }

    [Fact]
    public void Length_IsCheckedOnTheAbsoluteUriBeforeRemovingTracking() {
        const string prefix = "https://instagram.com/reel/oats/?tracking=";
        string limit = prefix.PadRight(1400, 'x');
        string escaped = limit[..^1] + "é";

        Assert.Multiple(
            () => Assert.True(RecipeSourceUrlPolicy.TryNormalizeForAttribution(limit, out _)),
            () => Assert.True(RecipeSourceUrlPolicy.TryNormalizeForDownload(limit, out _)),
            () => Assert.False(RecipeSourceUrlPolicy.TryNormalizeForAttribution(limit + "x", out _)),
            () => Assert.False(RecipeSourceUrlPolicy.TryNormalizeForDownload(limit + "x", out _)),
            () => Assert.False(RecipeSourceUrlPolicy.TryNormalizeForAttribution(escaped, out _)),
            () => Assert.False(RecipeSourceUrlPolicy.TryNormalizeForDownload(escaped, out _)));
    }

    [Fact]
    public void Download_DecodesOnlyOneVkWrapper() {
        const string target = "https://vk.ru/away.php?to=https://example.org/recipe";
        string wrapper = "https://vk.ru/away.php?to=" + Uri.EscapeDataString(target);

        Assert.True(RecipeSourceUrlPolicy.TryNormalizeForDownload(wrapper, out Uri? url));
        Assert.Equal(target, url!.AbsoluteUri);
    }
}
