using System.IO.Compression;
using System.Text;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.ReadModel.Composition;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class PersonalDataArchiveTests {
    [Fact]
    public async Task Archive_ContainsOwnRecordsAndNeverSerializesCredentialsOrForeignAccounts() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var context = new FoodDiaryDbContext(options);
        var owner = User.Create("archive-owner@example.test", "password-hash-must-not-be-exported");
        owner.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2000, ProteinTarget: 110,
            CalorieCyclingEnabled: true, ScaleMacrosWithCalories: true));
        var stranger = User.Create("foreign-account-must-not-be-exported@example.test", "foreign-hash");
        context.Users.AddRange(owner, stranger);
        var firstList = ShoppingList.Create(owner.Id, "Market");
        var secondList = ShoppingList.Create(owner.Id, "Bakery");
        var foreignList = ShoppingList.Create(stranger.Id, "Foreign shopping list");
        var checkedAt = new DateTime(2030, 1, 2, 10, 0, 0, DateTimeKind.Utc);
        firstList.AddItem("Oats", productId: null, amount: 275.5, MeasurementUnit.G, category: "Grains",
            isChecked: true, sortOrder: 0, aisle: "A3", note: "For breakfast", checkedOnUtc: checkedAt);
        secondList.AddItem("Bread", productId: null, amount: null, unit: null, category: null, isChecked: false, sortOrder: 0);
        foreignList.AddItem("Foreign item", productId: null, amount: null, unit: null, category: null, isChecked: false, sortOrder: 0,
            note: "Foreign shopping note");
        context.Set<ShoppingList>().AddRange(firstList, secondList, foreignList);
        context.Set<UserActivity>().AddRange(
            UserActivity.Create(owner.Id, new DateTime(2030, 1, 2, 12, 0, 0, DateTimeKind.Utc)),
            UserActivity.Create(stranger.Id, new DateTime(2031, 1, 2, 12, 0, 0, DateTimeKind.Utc)));
        await context.SaveChangesAsync();
        var services = new ServiceCollection();
        services.AddSingleton<ICompositionReadContext>(context);
        services.AddSingleton(TimeProvider.System);
        services.AddReadModelComposition();
        await using ServiceProvider provider = services.BuildServiceProvider();

        byte[] bytes = await provider.GetRequiredService<IPersonalDataArchiveReader>().ReadArchiveAsync(owner.Id, CancellationToken.None);

        await using var zip = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read);
        Assert.NotNull(zip.GetEntry("manifest.json"));
        Assert.NotNull(zip.GetEntry("UserPrivacyConsentEvent.json"));
        using var text = new StreamReader(await zip.GetEntry("User.json")!.OpenAsync(CancellationToken.None), Encoding.UTF8);
        string json = await text.ReadToEndAsync(CancellationToken.None);
        Assert.Contains("archive-owner@example.test", json, StringComparison.Ordinal);
        Assert.DoesNotContain("password", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("hash", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("foreign-account", json, StringComparison.Ordinal);
        Assert.Contains("2030-01-02T12:00:00Z", json, StringComparison.Ordinal);
        Assert.DoesNotContain("2031-01-02", json, StringComparison.Ordinal);
        Assert.Null(zip.GetEntry("FertilitySignal.json"));
        using JsonDocument profile = ReadSection(zip, "UserNutritionProfile.json");
        using JsonDocument history = ReadSection(zip, "UserGoalRevision.json");
        Assert.True(Assert.Single(profile.RootElement.EnumerateArray()).GetProperty("scaleMacrosWithCalories").GetBoolean());
        Assert.Contains(history.RootElement.EnumerateArray(), row => row.GetProperty("scaleMacrosWithCalories").GetBoolean());
        AssertOwnShoppingItems(zip, firstList, secondList, checkedAt);
    }

    private static void AssertOwnShoppingItems(ZipArchive zip, ShoppingList firstList, ShoppingList secondList, DateTime checkedAt) {
        using JsonDocument manifest = ReadSection(zip, "manifest.json");
        using JsonDocument shopping = ReadSection(zip, "ShoppingListItem.json");
        JsonElement oats = Assert.Single(shopping.RootElement.EnumerateArray(), item =>
            string.Equals(item.GetProperty("name").GetString(), "Oats", StringComparison.Ordinal));
        JsonElement bread = Assert.Single(shopping.RootElement.EnumerateArray(), item =>
            string.Equals(item.GetProperty("name").GetString(), "Bread", StringComparison.Ordinal));
        Assert.Equal(2, shopping.RootElement.GetArrayLength());
        Assert.Equal(2, manifest.RootElement.GetProperty("sections").GetProperty("ShoppingListItem").GetInt32());
        Assert.Equal(firstList.Id.Value, oats.GetProperty("shoppingListId").GetProperty("value").GetGuid());
        Assert.Equal(secondList.Id.Value, bread.GetProperty("shoppingListId").GetProperty("value").GetGuid());
        Assert.Equal(275.5, oats.GetProperty("amount").GetDouble());
        Assert.Equal("G", oats.GetProperty("unit").GetString());
        Assert.Equal("A3", oats.GetProperty("aisle").GetString());
        Assert.Equal("For breakfast", oats.GetProperty("note").GetString());
        Assert.True(oats.GetProperty("isChecked").GetBoolean());
        Assert.Equal(checkedAt, oats.GetProperty("checkedOnUtc").GetDateTime());
        Assert.False(bread.GetProperty("isChecked").GetBoolean());
        Assert.Equal(JsonValueKind.Null, bread.GetProperty("amount").ValueKind);
    }

    private static JsonDocument ReadSection(ZipArchive archive, string name) {
        ZipArchiveEntry? entry = archive.GetEntry(name);
        Assert.NotNull(entry);
        using Stream stream = entry.Open();
        return JsonDocument.Parse(stream);
    }
}
