using FoodDiary.Modules.Images.Domain.Entities.Assets;

namespace FoodDiary.Modules.Images.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class ImageAssetPersistenceShapeTests {
    [Fact]
    public void PersistenceConstructor_CannotExposeOrPromoteAnUnconfirmedAsset() {
        ImageAsset asset = Assert.IsType<ImageAsset>(Activator.CreateInstance(typeof(ImageAsset), nonPublic: true));

        Assert.Multiple(
            () => Assert.Empty(asset.ObjectKey),
            () => Assert.Empty(asset.Url),
            () => Assert.False(asset.IsConfirmed),
            () => Assert.Throws<InvalidOperationException>(asset.Promote));
    }
}
