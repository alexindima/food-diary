using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Application.Abstractions.Models;

public sealed record ImageAssetAccessRow(ImageAssetId Id, string Url, bool IsPrivate, bool IsConfirmed);
