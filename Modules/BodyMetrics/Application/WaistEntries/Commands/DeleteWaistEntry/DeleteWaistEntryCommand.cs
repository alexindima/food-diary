using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.DeleteWaistEntry;

public record DeleteWaistEntryCommand(
    Guid? UserId,
    Guid WaistEntryId,
    string ExpectedRevision
) : ICommand<Result>, IUserRequest;
