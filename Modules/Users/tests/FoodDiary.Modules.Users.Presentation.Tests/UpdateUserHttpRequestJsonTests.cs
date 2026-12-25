using System.Text.Json;
using FoodDiary.Modules.Users.Application.Commands.UpdateUser;
using FoodDiary.Modules.Users.Presentation.Mappings;
using FoodDiary.Modules.Users.Presentation.Requests;

namespace FoodDiary.Modules.Users.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class UpdateUserHttpRequestJsonTests {
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    [Theory]
    [InlineData("{\"language\":\"ru\"}", false, null)]
    [InlineData("{\"measurementSystemSpecified\":true}", false, null)]
    [InlineData("{\"measurementSystem\":null}", true, null)]
    [InlineData("{\"measurementSystem\":\"imperial\"}", true, "imperial")]
    public void Deserialize_TracksMeasurementSystemOnlyWhenIncluded(string json, bool specified, string? value) {
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(json, Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Equal(specified, command.MeasurementSystemSpecified);
        Assert.Equal(value, command.MeasurementSystem);
    }

    [Theory]
    [InlineData("{}", false)]
    [InlineData("{\"language\":\"ru\"}", false)]
    [InlineData("{\"heightCm\":null}", true)]
    [InlineData("{\"heightCmSpecified\":true}", false)]
    public void Deserialize_DistinguishesClearedHeightFromOmittedMeasurement(string json, bool specified) {
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(json, Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Null(request.HeightCm),
            () => Assert.Equal(specified, request.HeightCmSpecified),
            () => Assert.Null(command.HeightCm),
            () => Assert.Equal(specified, command.HeightCmSpecified));
    }

    [Fact]
    public void Deserialize_SelectedHeightRetainsValueAndPresence() {
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(
            "{\"heightCm\":181.2}", Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Equal(181.2, command.HeightCm),
            () => Assert.True(command.HeightCmSpecified));
    }

    [Theory]
    [InlineData("{}", false)]
    [InlineData("{\"language\":\"ru\"}", false)]
    [InlineData("{\"profileImage\":null}", true)]
    [InlineData("{\"profileImageAssetId\":null}", true)]
    [InlineData("{\"profileImage\":null,\"profileImageAssetId\":null}", true)]
    [InlineData("{\"profileImageSpecified\":true}", false)]
    public void Deserialize_DistinguishesClearedAvatarFromOmittedImage(string json, bool specified) {
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(json, Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Null(command.ProfileImage),
            () => Assert.Null(command.ProfileImageAssetId),
            () => Assert.Equal(specified, request.ProfileImageSpecified),
            () => Assert.Equal(specified, command.ProfileImageSpecified));
    }

    [Fact]
    public void Deserialize_SelectedAvatarRetainsValueAndPresence() {
        var assetId = Guid.NewGuid();
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(
            $"{{\"profileImageAssetId\":\"{assetId}\"}}", Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Equal(assetId, command.ProfileImageAssetId),
            () => Assert.True(command.ProfileImageSpecified));
    }

    [Theory]
    [InlineData("{}", false)]
    [InlineData("{\"language\":\"ru\"}", false)]
    [InlineData("{\"birthDate\":null}", true)]
    [InlineData("{\"birthDateSpecified\":true}", false)]
    public void Deserialize_DistinguishesClearFromOmittedDate(string json, bool specified) {
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(json, Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Null(request.BirthDate),
            () => Assert.Equal(specified, request.BirthDateSpecified),
            () => Assert.Null(command.BirthDate),
            () => Assert.Equal(specified, command.BirthDateSpecified));
    }

    [Fact]
    public void Deserialize_SelectedDateRetainsValueAndPresence() {
        UpdateUserHttpRequest request = Assert.IsType<UpdateUserHttpRequest>(JsonSerializer.Deserialize<UpdateUserHttpRequest>(
            "{\"birthDate\":\"2000-10-02T00:00:00Z\"}", Options));
        UpdateUserCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Equal(new DateTime(2000, 10, 2, 0, 0, 0, DateTimeKind.Utc), command.BirthDate),
            () => Assert.True(command.BirthDateSpecified));
    }

    [Fact]
    public void Serialize_DoesNotExposePresenceMetadata() {
        var request = new UpdateUserHttpRequest { BirthDate = null, HeightCm = null, ProfileImage = null };
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(request, Options));

        Assert.Multiple(
            () => Assert.Equal(JsonValueKind.Null, json.RootElement.GetProperty("birthDate").ValueKind),
            () => Assert.Equal(JsonValueKind.Null, json.RootElement.GetProperty("heightCm").ValueKind),
            () => Assert.False(json.RootElement.TryGetProperty("heightCmSpecified", out _)),
            () => Assert.False(json.RootElement.TryGetProperty("birthDateSpecified", out _)),
            () => Assert.False(json.RootElement.TryGetProperty("profileImageSpecified", out _)));
    }
}
