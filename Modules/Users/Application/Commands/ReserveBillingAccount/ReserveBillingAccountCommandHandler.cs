using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Users.Application.Commands.ReserveBillingAccount;

public sealed class ReserveBillingAccountCommandHandler(
    IUserBillingAccountLock accounts,
    IUserBillingProfileReadModelRepository profiles) : IRequestHandler<ReserveBillingAccountCommand, UserBillingProfileModel?> {
    public async Task<UserBillingProfileModel?> Handle(ReserveBillingAccountCommand request, CancellationToken cancellationToken) {
        // A concurrent deactivation must either be seen here or wait for the reservation to commit.
        await accounts.LockAccountAsync(request.UserId, cancellationToken);
        return await profiles.GetBillingProfileIncludingDeletedAsync(request.UserId, cancellationToken);
    }
}
