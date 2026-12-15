using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

namespace FoodDiary.Modules.Notifications.Application.Commands.UpsertWebPushSubscription;

public sealed record UpsertWebPushSubscriptionCommand(
    Guid? UserId,
    string Endpoint,
    string P256Dh,
    string Auth,
    DateTime? ExpirationTimeUtc,
    string? Locale,
    string? UserAgent,
    string? ExpectedRevision = null) : ICommand<Result>, IAtomicCommand, IUserRequest;
