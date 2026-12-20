using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.EmailTemplates.Contracts.Commands.UpsertEmailTemplate;

public sealed record UpsertEmailTemplateCommand(
    string Key,
    string Locale,
    string Subject,
    string HtmlBody,
    string TextBody,
    bool IsActive) : IRequest<Result<EmailTemplateReadModel>>, IStagedCommand;
