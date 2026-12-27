using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Commands.RequestCycleExportCode;

public sealed record RequestCycleExportCodeCommand(
    Guid? UserId, DateOnly DateFrom, DateOnly DateTo, int? TimeZoneOffsetMinutes, string Channel)
    : ICommand<Result<CycleExportCodeModel>>, IUserRequest;
