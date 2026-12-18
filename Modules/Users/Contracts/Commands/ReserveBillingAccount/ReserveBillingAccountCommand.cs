using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;

// The caller owns the transaction and must commit its renewal intent before calling a provider.
public sealed record ReserveBillingAccountCommand(UserId UserId) : IRequest<UserBillingProfileModel?>, IRequiresTransaction;
