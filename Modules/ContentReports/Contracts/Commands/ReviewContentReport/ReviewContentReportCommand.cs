using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.ContentReports.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.ContentReports.Contracts.Commands.ReviewContentReport;

public sealed record ReviewContentReportCommand(
    ContentReportId ReportId,
    UserId ReviewerUserId,
    string? AdminNote) : IRequest<Result>, IStagedCommand;
