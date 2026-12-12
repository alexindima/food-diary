using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

namespace FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;

public sealed record SendClientTaskRemindersCommand(DateTime? RunStartedAtUtc = null) : ICommand<int>, IAtomicCommand {
    public const int BatchSize = 100;
}
