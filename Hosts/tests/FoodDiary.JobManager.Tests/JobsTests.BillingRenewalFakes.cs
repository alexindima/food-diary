using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.StartUserPremiumTrial;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    private static BillingSubscription CreateSubscriptionSnapshot(
        User user,
        string provider,
        string externalCustomerId,
        string? externalSubscriptionId,
        string? externalPaymentMethodId,
        string status,
        DateTime periodStartUtc,
        DateTime periodEndUtc,
        string eventId,
        DateTime eventCreatedAtUtc) {
        var subscription = BillingSubscription.CreatePending(
            user.Id,
            provider,
            externalCustomerId,
            "price_monthly",
            "monthly");
        subscription.ApplyProviderSnapshot(
            provider,
            externalSubscriptionId,
            externalPaymentMethodId,
            "price_monthly",
            "monthly",
            status,
            periodStartUtc,
            periodEndUtc,
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            eventId,
            eventCreatedAtUtc);
        return subscription;
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeUserRepository(params User[] users) : RequestTestSender, IUserRepository {
        private readonly List<User> _users = [.. users];
        private readonly Role _premiumRole = Role.Create(RoleNames.Premium);

        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user =>
                IsAccessible(user) &&
                string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)));

        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user =>
                string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)));

        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user => IsAccessible(user) && user.Id == id));

        public Task<Result<UserBillingProfileModel>> GetAccessibleProfileAsync(UserId userId, CancellationToken cancellationToken = default) {
            User? user = _users.FirstOrDefault(candidate => IsAccessible(candidate) && candidate.Id == userId);
            return Task.FromResult(user is null
                ? Result.Failure<UserBillingProfileModel>(AuthenticationErrors.InvalidToken)
                : Result.Success(ToBillingProfile(user)));
        }

        public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            Result<UserBillingProfileModel> result = await GetAccessibleProfileAsync(userId, cancellationToken).ConfigureAwait(false);
            return result.IsFailure ? result.Error : null;
        }

        public async Task<UserBillingProfileModel?> GetProfileIncludingDeletedAsync(UserId userId, CancellationToken cancellationToken = default) {
            User? user = await GetByIdIncludingDeletedAsync(userId, cancellationToken).ConfigureAwait(false);
            return user is null ? null : ToBillingProfile(user);
        }

        public Task<Result<UserBillingProfileModel>> StartPremiumTrialAsync(
            UserId userId,
            DateTime startedAtUtc,
            TimeSpan duration,
            CancellationToken cancellationToken = default) {
            User? user = _users.FirstOrDefault(candidate => IsAccessible(candidate) && candidate.Id == userId);
            if (user is null) {
                return Task.FromResult(Result.Failure<UserBillingProfileModel>(AuthenticationErrors.InvalidToken));
            }

            user.StartPremiumTrial(startedAtUtc, duration);
            return Task.FromResult(Result.Success(ToBillingProfile(user)));
        }

        public Task EnsurePremiumRoleAsync(UserId userId, CancellationToken cancellationToken = default) {
            User user = _users.Single(candidate => candidate.Id == userId);
            if (!user.HasRole(RoleNames.Premium)) {
                user.ReplaceRoles([.. user.UserRoles.Select(userRole => userRole.Role), _premiumRole]);
            }

            return Task.CompletedTask;
        }

        public Task RemovePremiumRoleAsync(UserId userId, CancellationToken cancellationToken = default) {
            User user = _users.Single(candidate => candidate.Id == userId);
            if (user.HasRole(RoleNames.Premium)) {
                user.ReplaceRoles([
                    .. user.UserRoles
                        .Select(userRole => userRole.Role)
                        .Where(role => !string.Equals(role.Name, RoleNames.Premium, StringComparison.Ordinal)),
                ]);
            }

            return Task.CompletedTask;
        }

        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user => user.Id == id));

        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(null);

        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(
            long telegramUserId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(null);

        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(
            string? search,
            int page,
            int limit,
            bool includeDeleted,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<(IReadOnlyList<User> Items, int TotalItems)>((_users, _users.Count));

        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)>
            GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) =>
            Task.FromResult((_users.Count, _users.Count, 0, 0, (IReadOnlyList<User>)[.. _users.Take(recentLimit)]));

        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(
            IReadOnlyList<string> names,
            CancellationToken cancellationToken = default) {
            IReadOnlyList<Role> roles = names.Contains(RoleNames.Premium, StringComparer.Ordinal)
                ? [_premiumRole]
                : [];
            return Task.FromResult(roles);
        }

        public Task<User> AddAsync(User user, CancellationToken cancellationToken = default) {
            _users.Add(user);
            return Task.FromResult(user);
        }

        public Task UpdateAsync(User user, CancellationToken cancellationToken = default) => Task.CompletedTask;

        private static bool IsAccessible(User user) => user is { IsActive: true, DeletedAt: null };

        private static UserBillingProfileModel ToBillingProfile(User user) =>
            new(
                user.Id,
                user.Email,
                user.IsActive,
                user.DeletedAt is not null,
                user.HasRole(RoleNames.Premium),
                user.PremiumTrialStartedAtUtc,
                user.PremiumTrialEndsAtUtc);

        public override Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) => request switch {
            GetUserBillingProfileQuery r => (Task<TResponse>)(object)GetAccessibleProfileAsync(r.UserId, cancellationToken),
            GetUserBillingProfileIncludingDeletedQuery r => (Task<TResponse>)(object)GetProfileIncludingDeletedAsync(r.UserId, cancellationToken),
            ReserveBillingAccountCommand r => (Task<TResponse>)(object)GetProfileIncludingDeletedAsync(r.UserId, cancellationToken),
            StartUserPremiumTrialCommand r => (Task<TResponse>)(object)StartPremiumTrialAsync(r.UserId, r.StartedAtUtc, r.Duration, cancellationToken),
            EnsureUserPremiumRoleCommand r => (Task<TResponse>)(object)AsUnitAsync(EnsurePremiumRoleAsync(r.UserId, cancellationToken)),
            RemoveUserPremiumRoleCommand r => (Task<TResponse>)(object)AsUnitAsync(RemovePremiumRoleAsync(r.UserId, cancellationToken)),
            CheckUserAccessQuery r => (Task<TResponse>)(object)EnsureCanAccessAsync(r.UserId, cancellationToken),
            _ => throw new InvalidOperationException(request.GetType().Name),
        };
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryBillingSubscriptionRepository(params BillingSubscription[] subscriptions)
        : IBillingSubscriptionReadModelRepository, IBillingSubscriptionWriteRepository {
        public List<BillingSubscription> Subscriptions { get; } = [.. subscriptions];

        public Task<bool> HasUnresolvedRefundAsync(UserId userId, string pendingMetadata, CancellationToken cancellationToken) =>
            Task.FromResult(false);

        public Task<BillingSubscription?> GetByUserIdAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(Subscriptions.FirstOrDefault(subscription => subscription.UserId == userId));
        public Task<BillingSubscriptionOverviewReadModel?> GetOverviewReadModelByUserIdAsync(
            UserId userId,
            CancellationToken cancellationToken = default) {
            BillingSubscription? subscription = Subscriptions.FirstOrDefault(subscription => subscription.UserId == userId);
            return Task.FromResult(subscription is null
                ? null
                : new BillingSubscriptionOverviewReadModel(
                    subscription.Id,
                    subscription.UserId.Value,
                    subscription.Provider,
                    subscription.ExternalCustomerId,
                    subscription.Plan,
                    subscription.Status,
                    subscription.CurrentPeriodStartUtc,
                    subscription.CurrentPeriodEndUtc,
                    subscription.CancelAtPeriodEnd,
                    subscription.NextBillingAttemptUtc));
        }

        public Task<BillingSubscription?> GetByExternalCustomerIdAsync(
            string provider,
            string externalCustomerId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(Subscriptions.FirstOrDefault(subscription =>
                string.Equals(subscription.Provider, provider, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(subscription.ExternalCustomerId, externalCustomerId, StringComparison.Ordinal)));

        public Task<BillingSubscription?> GetByExternalSubscriptionIdAsync(
            string provider,
            string externalSubscriptionId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(Subscriptions.FirstOrDefault(subscription =>
                string.Equals(subscription.Provider, provider, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(subscription.ExternalSubscriptionId, externalSubscriptionId, StringComparison.Ordinal)));

        public Task<BillingSubscription?> GetByExternalPaymentMethodIdAsync(
            string provider,
            string externalPaymentMethodId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(Subscriptions.FirstOrDefault(subscription =>
                string.Equals(subscription.Provider, provider, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(subscription.ExternalPaymentMethodId, externalPaymentMethodId, StringComparison.Ordinal)));

        public Task<IReadOnlyList<BillingSubscription>> GetDueForRenewalAsync(
            string provider,
            DateTime dueAtUtc,
            int limit,
            CancellationToken cancellationToken = default) {
            IReadOnlyList<BillingSubscription> dueSubscriptions = Subscriptions
                .Where(subscription =>
                    string.Equals(subscription.Provider, provider, StringComparison.OrdinalIgnoreCase) &&
                    subscription.NextBillingAttemptUtc.HasValue &&
                    subscription.NextBillingAttemptUtc <= dueAtUtc)
                .Take(limit)
                .ToList();
            return Task.FromResult(dueSubscriptions);
        }

        public Task<BillingSubscription> AddAsync(
            BillingSubscription subscription,
            CancellationToken cancellationToken = default) {
            Subscriptions.Add(subscription);
            return Task.FromResult(subscription);
        }

        public Task UpdateAsync(BillingSubscription subscription, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingBillingPaymentRepository : IBillingPaymentReadRepository, IBillingPaymentWriteRepository {
        public List<BillingPayment> Payments { get; } = [];

        public Task<bool> HasActivationEvidenceAsync(UserId userId, BillingSubscriptionId subscriptionId, string provider,
            string customerId, string plan, string agreementId, DateTime? sinceUtc, CancellationToken cancellationToken) =>
            Task.FromResult(Payments.Any(payment => payment.UserId == userId && payment.BillingSubscriptionId == subscriptionId.Value &&
                string.Equals(payment.Provider, provider, StringComparison.Ordinal) &&
                string.Equals(payment.ExternalCustomerId, customerId, StringComparison.Ordinal) &&
                string.Equals(payment.Plan, plan, StringComparison.Ordinal) &&
                ((payment.Kind is BillingPaymentKinds.Checkout && payment.Status is BillingSubscription.PendingCheckoutStatus) ||
                 (provider is BillingProviderNames.Paddle && payment.Kind is BillingPaymentKinds.Transaction &&
                  ((payment.ProviderMetadataJson is BillingPayment.PaddleCheckoutOrigin &&
                    (payment.ExternalSubscriptionId is null || string.Equals(payment.ExternalSubscriptionId, agreementId, StringComparison.Ordinal))) ||
                   (string.Equals(payment.ExternalSubscriptionId, agreementId, StringComparison.Ordinal) && payment.Status is "paid" or "completed")))) &&
                (sinceUtc is null || payment.CreatedOnUtc >= sinceUtc)));

        public Task<BillingPayment?> GetLatestCheckoutAsync(UserId userId, BillingSubscriptionId subscriptionId,
            string provider, CancellationToken cancellationToken = default) =>
            Task.FromResult(Payments.Where(payment => payment.UserId == userId &&
                    payment.BillingSubscriptionId == subscriptionId.Value && string.Equals(payment.Provider, provider, StringComparison.Ordinal) &&
                    string.Equals(payment.Kind, BillingPaymentKinds.Checkout, StringComparison.Ordinal) &&
                    string.Equals(payment.Status, BillingSubscription.PendingCheckoutStatus, StringComparison.Ordinal))
                .OrderByDescending(payment => payment.CreatedOnUtc).ThenByDescending(payment => payment.Id).FirstOrDefault());

        public Task<BillingPayment?> GetByExternalPaymentIdAsync(
            string provider,
            string externalPaymentId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(Payments.FirstOrDefault(payment =>
                string.Equals(payment.Provider, provider, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(payment.ExternalPaymentId, externalPaymentId, StringComparison.Ordinal)));

        public Task<BillingPayment> AddAsync(BillingPayment payment, CancellationToken cancellationToken = default) {
            Payments.Add(payment);
            return Task.FromResult(payment);
        }

        public Task UpdateAsync(BillingPayment payment, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeRecurringBillingGateway(
        string provider,
        BillingRecurringPaymentModel renewal)
        : IBillingRecurringProviderGateway {
        public string Provider { get; } = provider;

        public Task<Result<BillingRecurringPaymentModel>> GetRecurringPaymentAsync(string paymentId,
            BillingRecurringPaymentRequestModel request, CancellationToken cancellationToken = default) =>
            CreateRecurringPaymentAsync(request, cancellationToken);

        public Task<Result<BillingRecurringPaymentModel>> CreateRecurringPaymentAsync(
            BillingRecurringPaymentRequestModel request,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(Result.Success(renewal));
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoOpBillingTransactionRunner : IBillingTransactionRunner {
        public Task ExecuteAsync(Func<CancellationToken, Task> operation, CancellationToken cancellationToken = default) =>
            operation(cancellationToken);

        public Task ExecuteSerializedAsync(
            string serializationKey,
            Func<CancellationToken, Task> operation,
            CancellationToken cancellationToken = default) =>
            operation(cancellationToken);
    }
}
