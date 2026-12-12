using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.SendAdminMailReply;

public sealed record SendAdminMailReplyCommand(Guid Id, Guid SubmissionId, string TextBody) : IRequest<Result>, IExternalEffectRequest {
    public const int MaximumBodyLength = 10000;
}
