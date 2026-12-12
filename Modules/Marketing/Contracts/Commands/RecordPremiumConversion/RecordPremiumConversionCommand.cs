using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Marketing.Contracts.Commands.RecordPremiumConversion;

public sealed record RecordPremiumConversionCommand(
    Guid UserId) : IRequest<Unit>, IStagedCommand;
