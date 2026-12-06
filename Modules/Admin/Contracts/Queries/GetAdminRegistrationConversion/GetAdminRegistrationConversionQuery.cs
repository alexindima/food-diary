using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationConversion;

/// <summary>Reports payment and Premium access signals for accounts registered during inclusive local dates.</summary>
public sealed record GetAdminRegistrationConversionQuery(
    DateOnly? From = null, DateOnly? To = null, string? TimeZoneId = null, DateTimeOffset? RegisteredBeforeUtc = null)
    : IRequest<Result<AdminRegistrationConversionModel>>;
