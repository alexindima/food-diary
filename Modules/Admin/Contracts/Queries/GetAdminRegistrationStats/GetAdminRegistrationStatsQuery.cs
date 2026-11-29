using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationStats;

/// <summary>Counts retained registrations across inclusive local dates, excluding the system owner and provisioned QA accounts.</summary>
public sealed record GetAdminRegistrationStatsQuery(DateOnly? From = null, DateOnly? To = null, string? TimeZoneId = null)
    : IRequest<Result<AdminRegistrationStatsModel>>;
