using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkTelegram;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.ResendEmailVerification;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Application.Services;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed partial class AuthenticationCommandHandlerTests : IDisposable {
    private readonly IDisposable _domainTimeScope;

    public AuthenticationCommandHandlerTests() {
        _domainTimeScope = DomainTime.Override(new StubDateTimeProvider());
    }

    public void Dispose() {
        _domainTimeScope.Dispose();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NullAuditLogger : IAuditLogger {
        public void Log(string action, UserId actorId, string? targetType = null, string? targetId = null, string? details = null) { }
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubAdminSsoService(UserId? exchangeUserId = null, long securityVersion = 0) : IAdminSsoService {
        public int CreateCodeCallCount { get; private set; }

        public Task<AdminSsoCode> CreateCodeAsync(AdminSsoIssuer issuer, CancellationToken cancellationToken = default) {
            CreateCodeCallCount++;
            return Task.FromResult(new AdminSsoCode("admin-sso-code", DateTime.UtcNow.AddMinutes(5)));
        }

        public Task<AdminSsoIssuer?> ExchangeCodeAsync(string code, CancellationToken cancellationToken = default) =>
            Task.FromResult(string.Equals(code, "admin-sso-code", StringComparison.Ordinal) && exchangeUserId is { } userId
                ? new AdminSsoIssuer(userId, Guid.NewGuid(), securityVersion)
                : null);
    }

    private static LinkTelegramCommandHandler CreateLinkTelegramHandler(
        StubUserRepository userRepository,
        StubTelegramAuthValidator? telegramAuthValidator = null,
        StubTelegramAssertionReplayGuard? replayGuard = null) =>
        new(
            CreateUserAuthenticationIdentityService(userRepository),
            telegramAuthValidator ?? new StubTelegramAuthValidator(),
            replayGuard ?? new StubTelegramAssertionReplayGuard());

    private static UserAuthenticationIdentityService CreateUserAuthenticationIdentityService(
        StubUserRepository userRepository,
        IPasswordHasher? passwordHasher = null) =>
        new(userRepository, userRepository, userRepository, passwordHasher ?? new StubPasswordHasher(), Substitute.For<IUserPremiumActivationService>(),
            Substitute.For<IUserCalendarAchievementEvaluationRequest>(), Substitute.For<IUserFacebookIdentityRepository>(),
            Substitute.For<IEmailLoginAccountStore>());

    private static IPasswordLoginThrottle CreatePasswordLoginThrottle() {
        IPasswordLoginThrottle throttle = Substitute.For<IPasswordLoginThrottle>();
        throttle.TryBeginAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new PasswordLoginAttempt("email-fingerprint", "owner"));
        throttle.CompleteAsync(Arg.Any<PasswordLoginAttempt>(), Arg.Any<PasswordLoginAttemptOutcome>(), Arg.Any<CancellationToken>())
            .Returns(returnThis: true);
        return throttle;
    }

    private static UserAuthenticationRegistrationService CreateUserAuthenticationRegistrationService(StubUserRepository userRepository) =>
        new(userRepository, userRepository, userRepository, new StubPasswordHasher());

    [ExcludeFromCodeCoverage]
    private sealed class StubTelegramAssertionReplayGuard(bool consume = true) : ITelegramAssertionReplayGuard {
        public Task<bool> TryConsumeAsync(string signedAssertion, DateTime expiresAtUtc, DateTime authDateUtc, CancellationToken cancellationToken = default) =>
            Task.FromResult(consume);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubUserRepository(User? user = null, params User[] otherUsers)
        : IUserRepository,
            IUserGoogleIdentityRepository,
            IUserRoleCatalogService,
            IUserContextService {
        private readonly List<User> _users = user is null ? [.. otherUsers] : [user, .. otherUsers];

        public int AddCallCount { get; private set; }
        public IReadOnlyCollection<User> Users => _users;

        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(_users.FirstOrDefault(candidate => string.Equals(candidate.Email, email, StringComparison.OrdinalIgnoreCase)));
        public Task<User?> GetByGoogleIdentityIncludingDeletedAsync(string issuer, string subject, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(_users.FirstOrDefault(candidate =>
                string.Equals(candidate.GoogleIssuer, issuer, StringComparison.Ordinal) &&
                string.Equals(candidate.GoogleSubject, subject, StringComparison.Ordinal)));
        public Task<User?> GetByIdAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(_users.FirstOrDefault(candidate => candidate is { IsActive: true, DeletedAt: null } && candidate.Id == userId));
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(_users.FirstOrDefault(candidate => candidate.Id == id));
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(_users.FirstOrDefault(candidate =>
                candidate is { IsActive: true, DeletedAt: null, TelegramUserId: not null } &&
                candidate.TelegramUserId == telegramUserId));
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(_users.FirstOrDefault(candidate =>
                candidate.TelegramUserId.HasValue &&
                candidate.TelegramUserId == telegramUserId));
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(string? search, int page, int limit, bool includeDeleted, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)> GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<Role>>([.. names.Select(Role.Create)]);

        public Task<IReadOnlyList<Role>> EnsureRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) =>
            GetRolesByNamesAsync(names, cancellationToken);

        public Task<User> AddAsync(User user, CancellationToken cancellationToken = default) {
            AddCallCount++;
            _users.Add(user);
            return Task.FromResult(user);
        }

        public Task UpdateAsync(User user, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
            User? accessibleUser = _users.FirstOrDefault(candidate => candidate is { IsActive: true, DeletedAt: null } && candidate.Id == userId);
            Error? accessError = CurrentUserAccessPolicy.EnsureCanAccess(accessibleUser);
            return Task.FromResult(accessError is not null
                ? Result.Failure<User>(accessError)
                : Result.Success(accessibleUser!));
        }

        public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            Result<User> result = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            return result.IsFailure ? result.Error : null;
        }

        public Task UpdateUserAsync(User user, CancellationToken cancellationToken) => UpdateAsync(user, cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubPasswordHasher : IPasswordHasher {
        public string Hash(string password) => password;

        public bool Verify(string password, string hashedPassword) => string.Equals(password, hashedPassword, StringComparison.Ordinal);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubDateTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(new(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc));
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedDomainTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubAuthenticationTokenService : IAuthenticationTokenService {
        public User? LastUser => null;
        public UserAuthenticationPrincipalModel? LastPrincipal { get; private set; }
        public AuthenticationClientContext? LastClientContext { get; private set; }
        public bool LastRememberMe { get; private set; }

        public Task<IssuedAuthenticationTokens> IssueFromPrincipalAsync(
            UserAuthenticationPrincipalModel principal,
            CancellationToken cancellationToken,
            AuthenticationClientContext? clientContext = null,
            bool rememberMe = false) {
            LastPrincipal = principal;
            LastClientContext = clientContext;
            LastRememberMe = rememberMe;
            return Task.FromResult(new IssuedAuthenticationTokens("access", "refresh"));
        }

        public Task<IssuedAuthenticationTokens?> RotateFromPrincipalAsync(
            UserAuthenticationPrincipalModel principal,
            RefreshTokenSessionId refreshSessionId,
            string expectedRefreshTokenHash,
            bool rememberMe,
            CancellationToken cancellationToken) =>
            Task.FromResult<IssuedAuthenticationTokens?>(new IssuedAuthenticationTokens("access", "refresh"));

    }

    [ExcludeFromCodeCoverage]
    private sealed class StubNotificationRepository(params Notification[] notifications)
        : INotificationLookupRepository, INotificationReadModelRepository, INotificationWriteRepository {
        public List<Notification> Notifications { get; } = [.. notifications];

        public Task<IReadOnlyList<NotificationReadModel>> GetByUserReadModelsAsync(UserId userId, string? excludedType, int limit = 50, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<NotificationReadModel>>([.. Notifications
                .Where(notification => notification.UserId == userId && !string.Equals(notification.Type, excludedType, StringComparison.Ordinal))
                .Take(limit)
                .Select(notification => new NotificationReadModel(
                    notification.Id.Value,
                    notification.Type,
                    notification.ReferenceId,
                    notification.PayloadJson,
                    notification.IsRead,
                    notification.CreatedOnUtc))]);

        public Task<Notification?> GetByIdAsync(NotificationId id, bool asTracking = false, CancellationToken cancellationToken = default) =>
            Task.FromResult<Notification?>(Notifications.FirstOrDefault(x => x.Id == id));

        public Task<Notification> AddAsync(Notification notification, CancellationToken cancellationToken = default) {
            Notifications.Add(notification);
            return Task.FromResult(notification);
        }

        public Task UpdateAsync(Notification notification, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<bool> ExistsAsync(UserId userId, string type, string referenceId, CancellationToken cancellationToken = default) =>
            Task.FromResult(Notifications.Any(x => x.UserId == userId && string.Equals(x.Type, type, StringComparison.Ordinal) && string.Equals(x.ReferenceId, referenceId, StringComparison.Ordinal)));

        public Task<int> GetVisibleUnreadCountAsync(UserId userId, string? excludedType, CancellationToken cancellationToken = default) =>
            Task.FromResult(Notifications.Count(x => x.UserId == userId && !x.IsRead && !string.Equals(x.Type, excludedType, StringComparison.Ordinal)));

        public Task MarkAllReadAsync(UserId userId, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<int> DeleteExpiredBatchAsync(
            IReadOnlyCollection<string> transientTypes,
            DateTime transientReadOlderThanUtc,
            DateTime transientUnreadOlderThanUtc,
            DateTime standardReadOlderThanUtc,
            DateTime standardUnreadOlderThanUtc,
            int batchSize,
            CancellationToken cancellationToken = default) => Task.FromResult(0);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubNotificationWriter(INotificationWriteRepository notificationRepository) : INotificationWriter {
        public async Task AddAsync(
            NotificationRequest request,
            bool sendWebPush = false,
            CancellationToken cancellationToken = default) =>
            await notificationRepository.AddAsync(
                Notification.Create(request.UserId, request.Type, request.PayloadJson, request.ReferenceId),
                cancellationToken).ConfigureAwait(false);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubEmailVerificationNotifier(bool throwOnNotify = false) : IEmailVerificationNotifier {
        public Guid? LastUserId { get; private set; }

        public Task NotifyEmailVerifiedAsync(Guid userId, CancellationToken cancellationToken = default) {
            if (throwOnNotify) {
                throw new InvalidOperationException("notification failed");
            }

            LastUserId = userId;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubEmailSender(bool throwOnEmailVerification = false, bool throwOnPasswordReset = false) : IEmailSender {
        public EmailVerificationMessage? LastEmailVerification { get; private set; }
        public PasswordResetMessage? LastPasswordReset { get; private set; }
        public EmailLoginCodeMessage? LastEmailLoginCode { get; private set; }

        public Task SendEmailLoginCodeAsync(EmailLoginCodeMessage message, CancellationToken cancellationToken) {
            cancellationToken.ThrowIfCancellationRequested();
            LastEmailLoginCode = message;
            return Task.CompletedTask;
        }

        public Task SendEmailVerificationAsync(EmailVerificationMessage message, CancellationToken cancellationToken) {
            if (throwOnEmailVerification) {
                throw new InvalidOperationException("smtp failed");
            }

            LastEmailVerification = message;
            return Task.CompletedTask;
        }

        public Task SendPasswordResetAsync(PasswordResetMessage message, CancellationToken cancellationToken) {
            if (throwOnPasswordReset) {
                throw new InvalidOperationException("smtp failed");
            }

            LastPasswordReset = message;
            return Task.CompletedTask;
        }

        public Task SendAccountCreatedAsync(AccountCreatedMessage message, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubTelegramAuthValidator(bool validateFailure = false) : ITelegramAuthValidator {
        public Result<TelegramInitData> ValidateInitData(string initData) =>
            validateFailure
                ? Result.Failure<TelegramInitData>(
                    Errors.Validation.Invalid("initData", "Invalid Telegram init data."))
                : Result.Success(
                    new TelegramInitData(123456, "alex", "Alex", "User", PhotoUrl: null, "en", DateTime.UtcNow, ReplayIdentity: "proof", ExpiresAtUtc: DateTime.UtcNow.AddDays(1)));
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubTelegramLoginWidgetValidator(bool validateFailure = false) : ITelegramLoginWidgetValidator {
        public Result<TelegramInitData> ValidateLoginWidget(TelegramLoginWidgetData data) =>
            validateFailure
                ? Result.Failure<TelegramInitData>(
                    Errors.Validation.Invalid("hash", "Invalid Telegram login widget hash."))
                : Result.Success(
                    new TelegramInitData(data.Id, data.Username, data.FirstName, data.LastName, data.PhotoUrl, LanguageCode: null, DateTime.UtcNow, ReplayIdentity: "proof", ExpiresAtUtc: DateTime.UtcNow.AddDays(1)));
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubGoogleTokenValidator(GoogleIdentityPayload payload, bool validateFailure = false) : IGoogleTokenValidator {
        public Task<Result<GoogleIdentityPayload>> ValidateCredentialAsync(
            string credential,
            CancellationToken cancellationToken) =>
            Task.FromResult(validateFailure
                ? Result.Failure<GoogleIdentityPayload>(
                    Errors.Validation.Invalid("credential", "Invalid Google credential."))
                : Result.Success(payload));
    }

    private static IAuthEmailSendLimiter EmailLimiter(bool allowed = true) {
        IAuthEmailSendLimiter limiter = Substitute.For<IAuthEmailSendLimiter>();
        limiter.TryAcquireAsync(Arg.Any<string>(), Arg.Any<AuthEmailPurpose>(), Arg.Any<CancellationToken>()).Returns(allowed);
        return limiter;
    }

    private static ResendEmailVerificationCommandHandler CreateResendEmailVerificationHandler(
        User user,
        StubEmailSender sender,
        IAuthEmailSendLimiter? limiter = null) =>
        new(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)),
            new StubPasswordHasher(),
            sender,
            new StubDateTimeProvider(),
            limiter ?? EmailLimiter());

    [ExcludeFromCodeCoverage]
    private sealed class ImmediatePostCommitActionQueue : IPostCommitActionQueue {
        public void Discard() { }
        public bool HasActions => false;

        public void Enqueue(string actionName, Func<CancellationToken, Task> action) {
            action(CancellationToken.None).GetAwaiter().GetResult();
        }

        public Task FlushAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
