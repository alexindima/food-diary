using System.Text.Json;
using FoodDiary.Modules.Marketing.Domain.ValueObjects;
using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Marketing.Contracts.Commands.RecordPremiumConversion;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.StartUserPremiumTrial;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;
using FoodDiary.Testing;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Marketing.Application.Abstractions.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using System.Reflection;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

[ExcludeFromCodeCoverage]
public partial class BillingFeatureTests {
    private static readonly DateTime Now = new(2026, 4, 28, 10, 0, 0, DateTimeKind.Utc);

    private static GetBillingOverviewQueryHandler CreateBillingOverviewHandler(
        ISender billingUserContextService,
        IBillingSubscriptionReadModelRepository billingSubscriptionRepository,
        IBillingPublicConfigProvider billingPublicConfigProvider,
        TimeProvider dateTimeProvider) =>
        new(
            billingUserContextService,
            billingSubscriptionRepository,
            CreateCheckoutAvailability(billingPublicConfigProvider),
            dateTimeProvider);

    private static BillingCheckoutAvailability CreateCheckoutAvailability(IBillingPublicConfigProvider config) =>
        new(config, Substitute.For<IBillingWebhookEventReadRepository>(), Substitute.For<IStarsRefundRecoveryReadRepository>(),
            Substitute.For<IBillingSettlementReadRepository>());

    [Fact]
    public async Task BillingWebhookContextResolver_WithoutSubscriptionOrUserId_ReturnsValidationFailure() {
        var resolver = new BillingWebhookContextResolver(
            new InMemoryBillingSubscriptionRepository(),
            new FakeUserRepository());
        var webhookModel = new BillingWebhookEventModel(
            "evt_missing_user",
            "payment.succeeded",
            "customer_missing",
            ExternalSubscriptionId: null,
            ExternalPaymentMethodId: null,
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            CancelAtPeriodEnd: false,
            CanceledAtUtc: null,
            TrialStartUtc: null,
            TrialEndUtc: null,
            Amount: null,
            Currency: null,
            ProviderMetadataJson: null,
            UserId: null);

        Result<BillingWebhookProcessingContext?> result = await resolver.ResolveAsync(
            BillingProviderNames.Paddle,
            webhookModel,
            new RecordingBillingWebhookEventRepository(),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task BillingWebhookContextResolver_WithEmptyWebhookUserId_ReturnsValidationFailure() {
        var resolver = new BillingWebhookContextResolver(
            new InMemoryBillingSubscriptionRepository(),
            new FakeUserRepository());
        var webhookModel = new BillingWebhookEventModel(
            "evt_empty_user",
            "payment.succeeded",
            "customer_empty_user",
            ExternalSubscriptionId: null,
            ExternalPaymentMethodId: null,
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            CancelAtPeriodEnd: false,
            CanceledAtUtc: null,
            TrialStartUtc: null,
            TrialEndUtc: null,
            Amount: null,
            Currency: null,
            ProviderMetadataJson: null,
            UserId: Guid.Empty);

        Result<BillingWebhookProcessingContext?> result = await resolver.ResolveAsync(
            BillingProviderNames.YooKassa,
            webhookModel,
            new RecordingBillingWebhookEventRepository(),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    private static ProcessBillingWebhookCommandHandler CreateWebhookHandler(
        IBillingProviderGateway gateway,
        FakeUserRepository userRepository,
        InMemoryBillingSubscriptionRepository subscriptionRepository,
        RecordingBillingPaymentRepository paymentRepository,
        RecordingBillingWebhookEventRepository webhookEventRepository,
        ISender? marketingConversionRecorder = null) {
        var dateTimeProvider = new FixedDateTimeProvider(Now);
        var billingAccessService = new BillingAccessService(userRepository, subscriptionRepository, dateTimeProvider);
        var contextResolver = new BillingWebhookContextResolver(subscriptionRepository, userRepository, paymentRepository);
        var subscriptionWriter = new BillingWebhookSubscriptionWriter(subscriptionRepository, dateTimeProvider);
        var paymentRecorder = new BillingWebhookPaymentRecorder(paymentRepository);
        var premiumRoleSyncer = new BillingWebhookPremiumRoleSyncer(
            billingAccessService,
            marketingConversionRecorder ?? new NoOpMarketingConversionRecorder());
        var eventProcessor = new BillingWebhookEventProcessor(
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            contextResolver,
            subscriptionWriter,
            paymentRecorder,
            premiumRoleSyncer,
            dateTimeProvider, new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));
        return new ProcessBillingWebhookCommandHandler(
            new FakeBillingProviderGatewayAccessor(gateway, gateway),
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            eventProcessor,
            dateTimeProvider);
    }

    private static User CreatePremiumUser(string email) {
        var user = User.Create(email, "hash");
        user.ReplaceRoles([Role.Create(RoleNames.Premium)]);
        return user;
    }

    private static UserBillingProfileModel CreateBillingProfile(User user) =>
        new(
            user.Id,
            user.Email,
            user.IsActive,
            user.DeletedAt is not null,
            user.HasRole(RoleNames.Premium),
            user.PremiumTrialStartedAtUtc,
            user.PremiumTrialEndsAtUtc,
            user.IsEmailConfirmed,
            ManualPremiumEndsAtUtc: user.ManualPremiumEndsAtUtc,
            PremiumAccessEndsAtUtc: user.PremiumAccessEndsAtUtc);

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
        DateTime eventCreatedAtUtc,
        string? metadataJson = null) {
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
            eventCreatedAtUtc,
            metadataJson,
            eventCreatedAtUtc);
        return subscription;
    }

    private static BillingRecurringPaymentModel CreateRenewalPayment(
        string externalPaymentId,
        string externalPaymentMethodId,
        string eventId,
        string? metadataJson = null) =>
        new(
            externalPaymentId,
            externalPaymentMethodId,
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            eventId,
            7.99m,
            "USD",
            metadataJson);

    private static BillingWebhookEventModel CreateWebhookPaymentEvent(User user, string eventId, string externalSubscriptionId) =>
        new(
            eventId,
            "payment.succeeded",
            "customer_existing_webhook_payment",
            externalSubscriptionId,
            "pm_existing_webhook_payment",
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            CancelAtPeriodEnd: false,
            CanceledAtUtc: null,
            TrialStartUtc: null,
            TrialEndUtc: null,
            7.99m,
            "USD",
            ProviderMetadataJson: null,
            user.Id.Value);

    private static RenewDueSubscriptionsCommandHandler CreateRenewalHandler(
        InMemoryBillingSubscriptionRepository subscriptionRepository,
        RecordingBillingPaymentRepository paymentRepository,
        FakeUserRepository userRepository,
        IBillingRecurringProviderGateway renewalGateway,
        IBillingTransactionRunner? transactionRunner = null) =>
        new(
            subscriptionRepository,
            paymentRepository,
            userRepository,
            transactionRunner ?? new NoOpBillingTransactionRunner(),
            [renewalGateway],
            new BillingAccessService(userRepository, subscriptionRepository, new FixedDateTimeProvider(Now)),
            new FixedDateTimeProvider(Now));

    private static void SetPrivateProperty<TTarget, TValue>(TTarget target, string propertyName, TValue value) {
        PropertyInfo? property = typeof(TTarget).GetProperty(propertyName);
        Assert.NotNull(property);
        property!.SetValue(target, value);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeUserRepository(params User[] users)
: RequestTestSender, IUserRepository, IUserContextService {
        private readonly List<User> _users = [.. users];
        private readonly Role _premiumRole = Role.Create(RoleNames.Premium);

        public int UpdateCount { get; private set; }
        public int RoleMembershipWriteCount { get; private set; }

        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user =>
                IsAccessible(user) &&
                string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)));

        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user =>
                string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)));

        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(_users.FirstOrDefault(user => IsAccessible(user) && user.Id == id));

        public Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = _users.FirstOrDefault(candidate => IsAccessible(candidate) && candidate.Id == userId);
            return Task.FromResult(user is null
                ? Result.Failure<User>(AuthenticationErrors.InvalidToken)
                : Result.Success(user));
        }

        public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            Result<User> result = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            return result.IsFailure ? result.Error : null;
        }

        public Task<Result<UserBillingProfileModel>> GetAccessibleProfileAsync(
            UserId userId,
            CancellationToken cancellationToken = default) {
            User? user = _users.FirstOrDefault(candidate => IsAccessible(candidate) && candidate.Id == userId);
            return Task.FromResult(user is null
                ? Result.Failure<UserBillingProfileModel>(AuthenticationErrors.InvalidToken)
                : Result.Success(CreateBillingProfile(user)));
        }

        public async Task<UserBillingProfileModel?> GetProfileIncludingDeletedAsync(
            UserId userId,
            CancellationToken cancellationToken = default) {
            User? user = await GetByIdIncludingDeletedAsync(userId, cancellationToken).ConfigureAwait(false);
            return user is null ? null : CreateBillingProfile(user);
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
            UpdateCount++;
            return Task.FromResult(Result.Success(CreateBillingProfile(user)));
        }

        public Task EnsurePremiumRoleAsync(UserId userId, DateTime? accessEndsAtUtc, CancellationToken cancellationToken = default) {
            RoleMembershipWriteCount++;
            User user = _users.Single(candidate => candidate.Id == userId);
            user.SetPremiumAccessEnd(accessEndsAtUtc);
            if (!user.HasRole(RoleNames.Premium)) {
                user.ReplaceRoles([.. user.UserRoles.Select(userRole => userRole.Role), _premiumRole]);
            }

            return Task.CompletedTask;
        }

        public Task RemovePremiumRoleAsync(UserId userId, CancellationToken cancellationToken = default) {
            RoleMembershipWriteCount++;
            User user = _users.Single(candidate => candidate.Id == userId);
            if (user.HasRole(RoleNames.Premium)) {
                // Simulate the Users-owned membership SQL, which also supports deleted accounts.
                var memberships = (List<UserRole>)typeof(User)
                    .GetField("_userRoles", BindingFlags.Instance | BindingFlags.NonPublic)!.GetValue(user)!;
                memberships.RemoveAll(membership => string.Equals(membership.Role.Name, RoleNames.Premium, StringComparison.Ordinal));
                user.RecordExternalRoleMembershipChange();
            }

            return Task.CompletedTask;
        }

        public Task UpdateUserAsync(User user, CancellationToken cancellationToken) =>
            UpdateAsync(user, cancellationToken);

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

        public Task UpdateAsync(User user, CancellationToken cancellationToken = default) {
            UpdateCount++;
            return Task.CompletedTask;
        }

        private static bool IsAccessible(User user) => user is { IsActive: true, DeletedAt: null };

        public override Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) => request switch {
            GetUserBillingProfileQuery r => (Task<TResponse>)(object)GetAccessibleProfileAsync(r.UserId, cancellationToken),
            GetUserBillingProfileIncludingDeletedQuery r => (Task<TResponse>)(object)GetProfileIncludingDeletedAsync(r.UserId, cancellationToken),
            ReserveBillingAccountCommand r => (Task<TResponse>)(object)GetProfileIncludingDeletedAsync(r.UserId, cancellationToken),
            StartUserPremiumTrialCommand r => (Task<TResponse>)(object)StartPremiumTrialAsync(r.UserId, r.StartedAtUtc, r.Duration, cancellationToken),
            EnsureUserPremiumRoleCommand r => (Task<TResponse>)(object)AsUnitAsync(EnsurePremiumRoleAsync(r.UserId, r.AccessEndsAtUtc, cancellationToken)),
            RemoveUserPremiumRoleCommand r => (Task<TResponse>)(object)AsUnitAsync(RemovePremiumRoleAsync(r.UserId, cancellationToken)),
            CheckUserAccessQuery r => (Task<TResponse>)(object)EnsureCanAccessAsync(r.UserId, cancellationToken),
            _ => throw new InvalidOperationException(request.GetType().Name),
        };
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingUserRoleMembershipService : IUserRoleMembershipService {
        public List<UserId> EnsureRoleUserIds { get; } = [];
        public List<UserId> RemoveRoleUserIds { get; } = [];

        public Task EnsureRoleAsync(UserId userId, string roleName, CancellationToken cancellationToken = default) {
            Assert.Equal(RoleNames.Premium, roleName);
            EnsureRoleUserIds.Add(userId);
            return Task.CompletedTask;
        }

        public Task RemoveRoleAsync(UserId userId, string roleName, CancellationToken cancellationToken = default) {
            Assert.Equal(RoleNames.Premium, roleName);
            RemoveRoleUserIds.Add(userId);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryBillingSubscriptionRepository(params BillingSubscription[] subscriptions)
        : IBillingSubscriptionReadModelRepository, IBillingSubscriptionWriteRepository {
        public List<BillingSubscription> Subscriptions { get; } = [.. subscriptions];
        public UserId? UnresolvedRefundOwner { get; set; }

        public Task<bool> HasUnresolvedRefundAsync(UserId userId, string pendingMetadata, CancellationToken cancellationToken) =>
            Task.FromResult(UnresolvedRefundOwner == userId);

        public int UpdateCount { get; private set; }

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
                    subscription.NextBillingAttemptUtc,
                    subscription.ExternalSubscriptionId, CheckoutChangedUtc: subscription.ModifiedOnUtc ?? subscription.CreatedOnUtc));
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

        public Task UpdateAsync(BillingSubscription subscription, CancellationToken cancellationToken = default) {
            UpdateCount++;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingBillingPaymentRepository : IBillingPaymentReadRepository, IBillingPaymentWriteRepository {
        public List<BillingPayment> Payments { get; } = [];
        public bool ThrowAlreadyExistsOnAdd { get; init; }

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
            if (ThrowAlreadyExistsOnAdd) {
                throw new BillingPaymentAlreadyExistsException(payment.Provider, payment.ExternalPaymentId);
            }

            Payments.Add(payment);
            return Task.FromResult(payment);
        }

        public Task UpdateAsync(BillingPayment payment, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingBillingWebhookEventRepository : IBillingWebhookEventReadRepository, IBillingWebhookEventWriteRepository {
        public HashSet<string> ProcessedEventIds { get; } = [with(StringComparer.Ordinal)];
        public List<BillingWebhookEvent> Events { get; } = [];
        public bool ThrowAlreadyProcessedOnAdd { get; init; }
        public bool SimulateConcurrentReceipt { get; init; }
        public bool FailOnAdd { get; set; }

        public Task<BillingWebhookEvent?> FindByEventIdAsync(string provider, string eventId, CancellationToken cancellationToken) =>
            Task.FromResult(Events.SingleOrDefault(item => string.Equals(item.Provider, provider, StringComparison.Ordinal) &&
                string.Equals(item.EventId, eventId, StringComparison.Ordinal)));

        public Task<bool> ExistsAsync(string provider, string eventId, CancellationToken cancellationToken = default) =>
            Task.FromResult(ProcessedEventIds.Contains(eventId));

        public Task<bool> HasPendingActivationAsync(string provider, string customerId, CancellationToken cancellationToken) =>
            Task.FromResult(Events.Any(item => item.Status is not BillingWebhookEvent.ProcessedStatus &&
                string.Equals(item.Provider, provider, StringComparison.Ordinal) && item.ParsedEventJson is { } json &&
                JsonSerializer.Deserialize<BillingWebhookEventModel>(json) is { UpdatesSubscription: true, Status: "active" or "trialing" } activation &&
                string.Equals(activation.ExternalCustomerId, customerId, StringComparison.Ordinal)));

        public Task<bool> WasProcessedForAgreementAsync(
            string provider, string externalSubscriptionId, DateTime throughUtc, CancellationToken cancellationToken = default) =>
            Task.FromResult(Events.Any(item => string.Equals(item.Provider, provider, StringComparison.Ordinal) &&
                string.Equals(item.ExternalObjectId, externalSubscriptionId, StringComparison.Ordinal) &&
                item.Status is BillingWebhookEvent.ProcessedStatus && item.ProcessedAtUtc <= throughUtc));

        public Task<BillingWebhookEvent> AddAsync(
            BillingWebhookEvent webhookEvent,
            CancellationToken cancellationToken = default) {
            if (FailOnAdd) {
                throw new InvalidOperationException("Inbox storage unavailable.");
            }
            if (SimulateConcurrentReceipt) {
                Events.Add(webhookEvent);
                throw new BillingWebhookEventAlreadyProcessedException(webhookEvent.Provider, webhookEvent.EventId);
            }
            if (ThrowAlreadyProcessedOnAdd) {
                throw new BillingWebhookEventAlreadyProcessedException(webhookEvent.Provider, webhookEvent.EventId);
            }

            ProcessedEventIds.Add(webhookEvent.EventId);
            Events.Add(webhookEvent);
            return Task.FromResult(webhookEvent);
        }

        public Task<BillingWebhookEvent?> GetByIdAsync(BillingWebhookEventId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(Events.SingleOrDefault(webhookEvent => webhookEvent.Id == id));

        public Task<BillingWebhookEvent?> GetByIdForUpdateAsync(BillingWebhookEventId id, CancellationToken cancellationToken = default) =>
            GetByIdAsync(id, cancellationToken);

        public Task<IReadOnlyList<BillingWebhookEvent>> GetPendingAsync(
            int limit,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<BillingWebhookEvent>>([
                .. Events.Where(webhookEvent =>
                    (string.Equals(webhookEvent.Status, BillingWebhookEvent.ReceivedStatus, StringComparison.Ordinal) ||
                     string.Equals(webhookEvent.Status, BillingWebhookEvent.FailedStatus, StringComparison.Ordinal)) &&
                    webhookEvent.AttemptCount < 10 &&
                    (webhookEvent.NextAttemptAtUtc is null || webhookEvent.NextAttemptAtUtc <= DateTime.UtcNow))
                    .Take(limit),
            ]);

        public Task UpdateAsync(BillingWebhookEvent webhookEvent, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeBillingPublicConfigProvider(string? monthlyPriceId = null, string? yearlyPriceId = null) : IBillingPublicConfigProvider {
        public BillingPublicConfigModel GetPublicConfig() =>
            new(BillingProviderNames.Paddle, "test_client_token", [BillingProviderNames.Paddle, BillingProviderNames.YooKassa], monthlyPriceId, yearlyPriceId);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeBillingProviderGatewayAccessor(
        IBillingProviderGateway activeProvider,
        params IBillingProviderGateway[] providers)
        : IBillingProviderGatewayAccessor {
        private readonly Dictionary<string, IBillingProviderGateway> _providers = providers
            .Concat([activeProvider])
            .GroupBy(provider => provider.Provider, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(group => group.Key, group => group.First(), StringComparer.OrdinalIgnoreCase);

        public IBillingProviderGateway GetActiveProvider() => activeProvider;

        public IBillingProviderGateway? GetProviderOrDefault(string provider) =>
            _providers.GetValueOrDefault(provider);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeBillingProviderGateway(
        string provider,
        BillingCheckoutSessionModel? checkoutSession = null,
        BillingWebhookEventModel? webhookEvent = null,
        BillingPortalSessionModel? portalSession = null,
        Error? checkoutError = null,
        Error? portalError = null,
        Error? webhookError = null)
        : IBillingProviderGateway {
        public string Provider { get; } = provider;
        public BillingCheckoutSessionRequestModel? LastCheckoutRequest { get; private set; }

        public Task<Result<BillingCheckoutSessionModel>> CreateCheckoutSessionAsync(
            BillingCheckoutSessionRequestModel request,
            CancellationToken cancellationToken = default) {
            LastCheckoutRequest = request;
            if (checkoutError is not null) {
                return Task.FromResult(Result.Failure<BillingCheckoutSessionModel>(checkoutError));
            }

            return Task.FromResult(Result.Success(checkoutSession ?? new BillingCheckoutSessionModel(
                "session",
                "https://checkout.example/session",
                request.ExistingCustomerId ?? "customer",
                "price",
                request.Plan)));
        }

        public Task<Result<BillingPortalSessionModel>> CreatePortalSessionAsync(
            BillingPortalSessionRequestModel request,
            CancellationToken cancellationToken = default) {
            if (portalError is not null) {
                return Task.FromResult(Result.Failure<BillingPortalSessionModel>(portalError));
            }

            return Task.FromResult(Result.Success(portalSession ?? new BillingPortalSessionModel(
                $"https://billing.example/{request.CustomerId}")));
        }

        public Task<Result<BillingWebhookEventModel?>> ParseWebhookEventAsync(
            string payload,
            string signatureHeader,
            CancellationToken cancellationToken = default) {
            if (webhookError is not null) {
                return Task.FromResult(Result.Failure<BillingWebhookEventModel?>(webhookError));
            }

            return Task.FromResult(Result.Success<BillingWebhookEventModel?>(webhookEvent));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeRecurringBillingGateway(
        string provider,
        BillingRecurringPaymentModel renewal,
        Action? onPayment = null)
        : IBillingRecurringProviderGateway {
        public string Provider { get; } = provider;

        public Task<Result<BillingRecurringPaymentModel>> GetRecurringPaymentAsync(string paymentId,
            BillingRecurringPaymentRequestModel request, CancellationToken cancellationToken = default) =>
            CreateRecurringPaymentAsync(request, cancellationToken);
        public int CreatePaymentCallCount { get; private set; }

        public Task<Result<BillingRecurringPaymentModel>> CreateRecurringPaymentAsync(
            BillingRecurringPaymentRequestModel request,
            CancellationToken cancellationToken = default) {
            CreatePaymentCallCount++;
            onPayment?.Invoke();
            return Task.FromResult(Result.Success(renewal));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FailingRecurringBillingGateway(string providerName) : IBillingRecurringProviderGateway {
        public string Provider { get; } = providerName;

        public Task<Result<BillingRecurringPaymentModel>> GetRecurringPaymentAsync(string paymentId,
            BillingRecurringPaymentRequestModel request, CancellationToken cancellationToken = default) =>
            CreateRecurringPaymentAsync(request, cancellationToken);
        public int CreatePaymentCallCount { get; private set; }

        public Task<Result<BillingRecurringPaymentModel>> CreateRecurringPaymentAsync(
            BillingRecurringPaymentRequestModel request,
            CancellationToken cancellationToken = default) {
            CreatePaymentCallCount++;
            return Task.FromResult(Result.Failure<BillingRecurringPaymentModel>(
                BillingErrors.ProviderOperationFailed(Provider, "declined")));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoOpBillingTransactionRunner : IBillingTransactionRunner {
        public string? LastSerializationKey { get; private set; }

        public Task ExecuteAsync(Func<CancellationToken, Task> operation, CancellationToken cancellationToken = default) =>
            operation(cancellationToken);

        public Task ExecuteSerializedAsync(
            string serializationKey,
            Func<CancellationToken, Task> operation,
            CancellationToken cancellationToken = default) {
            LastSerializationKey = serializationKey;
            return operation(cancellationToken);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class DuplicatePaymentBillingTransactionRunner : IBillingTransactionRunner {
        private string? _firstKey;
        public int CompletionTransactionCount { get; private set; }

        public Task ExecuteAsync(
            Func<CancellationToken, Task> operation,
            CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Completion must reacquire the original serialization lock.");

        public Task ExecuteSerializedAsync(
            string serializationKey,
            Func<CancellationToken, Task> operation,
            CancellationToken cancellationToken = default) {
            if (_firstKey is null) {
                _firstKey = serializationKey;
                return Task.FromException(new BillingPaymentAlreadyExistsException(
                    BillingProviderNames.Paddle,
                    "pay_queued_duplicate_payment"));
            }
            Assert.Equal(_firstKey, serializationKey);
            CompletionTransactionCount++;
            return operation(cancellationToken);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoOpMarketingConversionRecorder : RequestTestSender {
        public Task RecordPremiumStartedAsync(Guid userId, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public override Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) => request switch {
            RecordPremiumConversionCommand r => (Task<TResponse>)(object)AsUnitAsync(RecordPremiumStartedAsync(r.UserId, cancellationToken)),
            _ => throw new InvalidOperationException(request.GetType().Name),
        };
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingMarketingConversionRecorder : RequestTestSender {
        public List<Guid> PremiumStartedUserIds { get; } = [];

        public Task RecordPremiumStartedAsync(Guid userId, CancellationToken cancellationToken = default) {
            PremiumStartedUserIds.Add(userId);
            return Task.CompletedTask;
        }

        public override Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) => request switch {
            RecordPremiumConversionCommand r => (Task<TResponse>)(object)AsUnitAsync(RecordPremiumStartedAsync(r.UserId, cancellationToken)),
            _ => throw new InvalidOperationException(request.GetType().Name),
        };
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryMarketingAttributionEventRepository(params MarketingAttributionEventRecord[] seedRecords)
        : IMarketingAttributionEventRepository {
        public List<MarketingAttributionEventRecord> Records { get; } = [.. seedRecords];

        public Task AddAsync(MarketingAttributionEventRecord record, CancellationToken cancellationToken = default) {
            Records.Add(record);
            return Task.CompletedTask;
        }

        public Task<int> DeleteOlderThanAsync(DateTime olderThanUtc, int batchSize, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<MarketingAttributionSummaryRecord> GetSummaryAsync(DateTime sinceUtc, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<MarketingAttributionEventRecord?> GetLandingAsync(AnonymousVisitorId anonymousId, MarketingSessionId sessionId, DateTime sinceUtc, CancellationToken cancellationToken = default) =>
            Task.FromResult<MarketingAttributionEventRecord?>(null);

        public Task<MarketingAttributionEventRecord?> GetLatestForUserAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(Records
                .Where(record => record.UserId == userId)
                .OrderByDescending(record => record.OccurredAtUtc)
                .FirstOrDefault());

        public Task<bool> ExistsForUserAsync(UserId userId, string eventType, CancellationToken cancellationToken = default) =>
            Task.FromResult(Records.Any(record =>
                record.UserId == userId &&
                string.Equals(record.EventType, eventType, StringComparison.Ordinal)));
    }
}
