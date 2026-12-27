# Users access contracts

Reference this project directly for current-user authorization and user ID parsing.
Keep ICurrentUserAccessService, CurrentUserAccessResolver and UserIdParser independent of profile, billing, administration and other Users requests.
Preserve the InvalidToken result for missing or empty IDs and propagate the owner's access errors and cancellation.
The persisted account check and its registration remain in Users. Do not expose entities, repositories or provider types here.
