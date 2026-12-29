using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Assistant;

namespace FoodDiary.Modules.Ai.Contracts.Commands.GenerateAssistantReply;

public sealed record GenerateAssistantReplyCommand(Guid Owner, Guid OperationId, string Language, string ContextJson)
    : IRequest<AssistantReply>, IIndependentlyCommittedRequest;
