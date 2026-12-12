using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Contracts.Admin.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Identity.Contracts.Email.Commands.UpsertEmailTemplate;

public sealed record UpsertEmailTemplateCommand(
    string Key,
    string Locale,
    string Subject,
    string HtmlBody,
    string TextBody,
    bool IsActive) : IRequest<Result<EmailTemplateReadModel>>, IStagedCommand;
