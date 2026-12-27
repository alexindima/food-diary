using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Notifications.Application.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetNotificationPreferences;

public sealed class GetNotificationPreferencesQueryHandler(
    IUserNotificationProfileReadService userProfileService)
    : IQueryHandler<GetNotificationPreferencesQuery, Result<NotificationPreferencesModel>> {
    public async Task<Result<NotificationPreferencesModel>> Handle(
        GetNotificationPreferencesQuery query,
        CancellationToken cancellationToken) {
        Result<UserNotificationProfileModel> result = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, userProfileService.GetAsync, static profile => profile.UserId.Value, cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<NotificationPreferencesModel>(result.Error);
        }

        return Result.Success(NotificationPreferenceMappings.ToModel(result.Value));
    }
}
