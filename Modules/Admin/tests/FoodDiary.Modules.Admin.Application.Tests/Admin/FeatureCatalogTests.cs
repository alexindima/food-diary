using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetEnabledFeatures;
using FoodDiary.Modules.Admin.Application.Services;
using FoodDiary.Modules.Admin.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Modules.Admin.Contracts.Models;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class FeatureCatalogTests {
    private static readonly FeatureDefinition Temporary = new("sample", "Sample", "Пример", "A test", "Тест");

    [Fact]
    public void Registration_RejectsAmbiguousKeysAndMissingTranslations() {
        Assert.Throws<InvalidOperationException>(() => new FeatureCatalog([Temporary, Temporary]));
        Assert.Throws<InvalidOperationException>(() => new FeatureCatalog([Temporary with { Key = "Sample" }]));
        Assert.Throws<InvalidOperationException>(() => new FeatureCatalog([Temporary with { Key = new string('x', 101) }]));
        Assert.Throws<InvalidOperationException>(() => new FeatureCatalog([Temporary with { DescriptionRu = " " }]));
    }

    [Fact]
    public void Resolution_IgnoresRetiredRowsAndClosesMissingOrInvalidSettings() {
        var catalog = new FeatureCatalog([Temporary, Temporary with { Key = "permanent", IsTemporary = false }]);
        var modes = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["permanent"] = "Everyone",
            ["retired"] = "Everyone",
            ["sample"] = "everyone",
        };
        AdminFeatureModel[] features = [.. catalog.Resolve(modes)];
        Assert.Equal(["permanent", "sample"], features.Select(item => item.Definition.Key), StringComparer.Ordinal);
        Assert.All(features, feature => Assert.False(feature.ReadyForRemoval));
        Assert.True(features[0].IsEnabled(isTester: false));
        Assert.False(features[1].IsEnabled(isTester: true));
        modes.Clear();
        Assert.All(catalog.Resolve(modes), feature => Assert.Equal("Off", feature.Mode));
    }

    [Fact]
    public async Task Access_DeniesAnonymousAndUnavailableAccountsAndSkipsEmptyRegistries() {
        var userId = Guid.NewGuid();
        IFeatureRolloutReader reader = Substitute.For<IFeatureRolloutReader>();
        var empty = new GetEnabledFeaturesQueryHandler(new FeatureCatalog([]), reader);
        var configured = new GetEnabledFeaturesQueryHandler(new FeatureCatalog([Temporary]), reader);

        Assert.Empty((await empty.Handle(new GetEnabledFeaturesQuery(userId), CancellationToken.None)).Value);
        Assert.Empty((await configured.Handle(new GetEnabledFeaturesQuery(Guid.Empty), CancellationToken.None)).Value);
        Assert.Empty(reader.ReceivedCalls());

        reader.ReadAsync(userId, Arg.Any<IReadOnlyCollection<string>>(), CancellationToken.None)
            .Returns((FeatureRolloutSnapshot?)null);
        Assert.Empty((await configured.Handle(new GetEnabledFeaturesQuery(userId), CancellationToken.None)).Value);
    }
}
