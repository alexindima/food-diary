using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RefreshToken;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Application.Services;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class RefreshTokenCommandHandlerTests {
    [Fact]
    public void LegacyJwtGenerator_DefaultSessionOverloadPreservesTokenArguments() {
        var user = UserId.New();
        DateTime expiry = new(2030, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var generator = new FakeJwtTokenGenerator(user, "test@example.com");
        IJwtTokenGenerator contract = generator;

        string token = contract.GenerateAccessToken(user, "test@example.com", ["Admin"], expiry, 12, RefreshTokenSessionId.New());

        Assert.Equal("unused-access-token", token);
        Assert.Equal((user, "test@example.com", "Admin", expiry, 12L), generator.AccessCall);
    }
    [Fact]
    public async Task Handle_WithLegacyTelegramBotRefreshToken_RejectsBeforeUpdatingAccountOrRotating() {
        User user = CreateUser("bot-refresh@example.com");
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        DateTime now = new FixedDateTimeProvider().GetUtcNow().UtcDateTime;
        var session = UserRefreshTokenSession.Create(jwt.RefreshSessionId, user.Id, SecurityTokenGenerator.HashForStorage("current-refresh-token"),
            rememberMe: false, "telegram-bot", ipAddress: null, userAgent: null, now.AddDays(-1), now.AddDays(29));
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(new InMemoryUserRepository(user), jwt,
            new FakePasswordHasher(), new InMemoryRefreshTokenSessionRepository(session), authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        Assert.True(result.IsFailure, "Legacy Telegram bot refresh tokens must not renew service access.");
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Null(user.LastLoginAtUtc);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WithStoredRefreshToken_RotatesTokens() {
        User user = CreateUser("refresh@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("new-access-token", result.Value.AccessToken);
        Assert.Equal("new-refresh-token", result.Value.RefreshToken);
        Assert.Equal(user.Email, result.Value.User.Email);
        Assert.Equal(1, authTokenService.IssueFromPrincipalCallCount);
        Assert.False(authTokenService.LastRememberMe);
        Assert.Equal(new FixedDateTimeProvider().GetUtcNow().UtcDateTime, user.LastLoginAtUtc);
    }

    [Fact]
    public async Task Handle_WithRememberMeRefreshToken_PreservesRememberMeOnRotation() {
        User user = CreateUser("remember-refresh@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("remember-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("remember-refresh-token"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(authTokenService.LastRememberMe);
    }

    [Fact]
    public async Task Handle_WhenAtomicRotationLosesRace_ReturnsInvalidToken() {
        User user = CreateUser("refresh-race@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService { RotationSucceeds = false };
        RefreshTokenCommandHandler handler = CreateHandler(
            repository,
            jwt,
            new FakePasswordHasher(),
            refreshSessions,
            authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(
            new RefreshTokenCommand("current-refresh-token"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task Handle_WithMismatchedStoredRefreshToken_ReturnsInvalidToken() {
        User user = CreateUser("refresh@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("other-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WhenJwtValidationFails_ReturnsInvalidToken() {
        User user = CreateUser("refresh@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, new InMemoryRefreshTokenSessionRepository(), authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("invalid-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WhenRefreshTokenDoesNotContainSessionId_ReturnsInvalidToken() {
        User user = CreateUser("refresh-no-session@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, new InMemoryRefreshTokenSessionRepository(), authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("refresh-token-without-session"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WhenUserIsMissing_ReturnsInvalidToken() {
        User jwtUser = CreateUser("jwt@example.com");
        User repositoryUser = CreateUser("other@example.com");
        var repository = new InMemoryUserRepository(repositoryUser);
        var jwt = new FakeJwtTokenGenerator(jwtUser.Id, jwtUser.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            jwtUser.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WhenStoredRefreshTokenIsMissing_ReturnsInvalidToken() {
        User user = CreateUser("refresh@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, new InMemoryRefreshTokenSessionRepository(), authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WithFastStorageHash_RotatesTokens() {
        User user = CreateUser("refresh-fast@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            SecurityTokenGenerator.HashForStorage("current-refresh-token"));
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("new-access-token", result.Value.AccessToken);
        Assert.Equal(1, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WithPreviousRefreshTokenInsideFormerGraceWindow_ReturnsInvalidToken() {
        User user = CreateUser("refresh-previous@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var now = new DateTime(2030, 3, 28, 12, 1, 0, DateTimeKind.Utc);
        UserRefreshTokenSession session = CreateRefreshSession(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}",
            now.AddMinutes(-1));
        session.Rotate(
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("rotated-refresh-token")}",
            rememberMe: false,
            now.AddSeconds(-30),
            TimeSpan.FromMinutes(2));
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(session);
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WithExpiredPreviousRefreshToken_ReturnsInvalidToken() {
        User user = CreateUser("refresh-previous-expired@example.com");
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var now = new DateTime(2030, 3, 28, 12, 3, 1, DateTimeKind.Utc);
        UserRefreshTokenSession session = CreateRefreshSession(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}",
            now.AddMinutes(-3));
        session.Rotate(
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("rotated-refresh-token")}",
            rememberMe: false,
            now.AddMinutes(-3),
            TimeSpan.FromMinutes(2));
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(session);
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WithInactiveUser_ReturnsInvalidToken() {
        User user = CreateUser("refresh@example.com");
        user.Deactivate();
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    [Fact]
    public async Task Handle_WithDeletedUser_ReturnsInvalidToken() {
        User user = CreateUser("refresh@example.com");
        user.DeleteAccount(DateTime.UtcNow);
        var repository = new InMemoryUserRepository(user);
        var jwt = new FakeJwtTokenGenerator(user.Id, user.Email);
        var hasher = new FakePasswordHasher();
        var refreshSessions = new InMemoryRefreshTokenSessionRepository(
            jwt.RefreshSessionId,
            user.Id,
            $"hashed:{SecurityTokenGenerator.NormalizeForSecureHashing("current-refresh-token")}");
        var authTokenService = new FakeAuthenticationTokenService();
        RefreshTokenCommandHandler handler = CreateHandler(repository, jwt, hasher, refreshSessions, authTokenService);

        Result<AuthenticationModel> result = await handler.Handle(new RefreshTokenCommand("current-refresh-token"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, authTokenService.IssueFromPrincipalCallCount);
    }

    private static User CreateUser(string email) => User.Create(email, "password-hash");

    private static RefreshTokenCommandHandler CreateHandler(
        InMemoryUserRepository repository,
        FakeJwtTokenGenerator jwt,
        FakePasswordHasher hasher,
        InMemoryRefreshTokenSessionRepository refreshSessions,
        FakeAuthenticationTokenService authenticationTokenService) =>
        new(
            new UserAuthenticationIdentityService(repository, repository, repository, hasher, Substitute.For<IUserPremiumActivationService>(),
                Substitute.For<IUserCalendarAchievementEvaluationRequest>(), Substitute.For<IUserFacebookIdentityRepository>(),
                Substitute.For<IEmailLoginAccountStore>()),
            new FixedDateTimeProvider(),
            jwt,
            hasher,
            refreshSessions,
            authenticationTokenService);

    private static UserRefreshTokenSession CreateRefreshSession(RefreshTokenSessionId id, UserId userId, string refreshTokenHash, DateTime nowUtc) =>
        UserRefreshTokenSession.Create(
            id,
            userId,
            refreshTokenHash,
            rememberMe: false,
            authProvider: "password",
            ipAddress: null,
            userAgent: null,
            nowUtc);

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryUserRepository(User user)
        : IUserRepository, IUserGoogleIdentityRepository {
        public Task<User?> GetByEmailAsync(string? email, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> GetByEmailIncludingDeletedAsync(string? email, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> GetByGoogleIdentityIncludingDeletedAsync(
            string issuer,
            string subject,
            CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> GetByIdAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(user.Id == userId && user is { IsActive: true, DeletedAt: null } ? user : null);
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(user.Id == id ? user : null);
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(string? search, int page, int limit, bool includeDeleted, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)> GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<User> AddAsync(User user, CancellationToken cancellationToken = default) => Task.FromResult(user);
        public Task UpdateAsync(User user, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeJwtTokenGenerator(UserId userId, string? email) : IJwtTokenGenerator {
        public (UserId, string?, string, DateTime?, long)? AccessCall { get; private set; }
        public RefreshTokenSessionId RefreshSessionId { get; } = new(Guid.Parse("f48a7411-0e37-4b0f-8094-c6b7c8bdb931"));

        public string GenerateAccessToken(UserId userId, string? email, IReadOnlyCollection<string> roles, long securityVersion = 0) => "unused-access-token";
        public string GenerateAccessToken(
            UserId userId,
            string? email,
            IReadOnlyCollection<string> roles,
            DateTime? expiresAtUtc,
            long securityVersion = 0) {
            AccessCall = (userId, email, string.Join(',', roles), expiresAtUtc, securityVersion);
            return "unused-access-token";
        }
        public string GenerateAccessToken(
            UserId userId,
            string? email,
            IReadOnlyCollection<string> roles,
            JwtImpersonationContext impersonation,
            long securityVersion = 0) => "unused-impersonation-access-token";
        public string GenerateRefreshToken(
            UserId userId,
            string? email,
            IReadOnlyCollection<string> roles,
            bool rememberMe = false,
            RefreshTokenSessionId? refreshSessionId = null) => "unused-refresh-token";
        public DateTime ReadAccessTokenExpirationUtc(string accessToken) => throw new NotSupportedException();
        public DateTime ReadRefreshTokenExpirationUtc(string refreshToken) => new(2030, 6, 28, 12, 0, 0, DateTimeKind.Utc);

        public (UserId userId, string? email, bool rememberMe, RefreshTokenSessionId? refreshSessionId)? ValidateToken(string token) =>
            token switch {
                "current-refresh-token" => (userId, email, false, RefreshSessionId),
                "remember-refresh-token" => (userId, email, true, RefreshSessionId),
                "refresh-token-without-session" => (userId, email, false, null),
                _ => null,
            };
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryRefreshTokenSessionRepository : IRefreshTokenSessionRepository {
        public Task<BrowserSessionProof?> ReadBrowserSessionProofAsync(RefreshTokenSessionId id, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<bool> TryRememberBrowserSessionAsync(BrowserSessionProof proof, DateTime nowUtc, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<bool> TryRenewBrowserSessionAsync(BrowserSessionProof proof, DateTime nowUtc, DateTime expiresAtUtc, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<bool> TryRecordBrowserActivityAsync(BrowserSessionProof proof, DateTime nowUtc, DateTime lastActiveBeforeUtc, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<int> DeleteInactiveBeforeAsync(DateTime olderThanUtc, int batchSize, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        private readonly List<UserRefreshTokenSession> _sessions = [];

        public InMemoryRefreshTokenSessionRepository() {
        }

        public InMemoryRefreshTokenSessionRepository(UserRefreshTokenSession session) {
            _sessions.Add(session);
        }

        public InMemoryRefreshTokenSessionRepository(RefreshTokenSessionId id, UserId userId, string refreshTokenHash) {
            _sessions.Add(CreateRefreshSession(
                id,
                userId,
                refreshTokenHash,
                new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc)));
        }

        public Task<UserRefreshTokenSession?> GetByIdAsync(RefreshTokenSessionId id, CancellationToken cancellationToken = default) =>
            Task.FromResult<UserRefreshTokenSession?>(_sessions.FirstOrDefault(session => session.Id == id));

        public Task<IReadOnlyList<UserRefreshTokenSession>> GetActiveByUserIdAsync(
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<UserRefreshTokenSession>>(
                _sessions.Where(session => session.UserId == userId && session.IsActive).ToList());

        public Task AddAsync(UserRefreshTokenSession session, CancellationToken cancellationToken = default) {
            _sessions.Add(session);
            return Task.CompletedTask;
        }

        public Task UpdateAsync(UserRefreshTokenSession session, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task<bool> TryRevalidateBrowserSessionAsync(RefreshTokenSessionId id, UserId userId, string expectedCredentialHash,
            long securityVersion, DateTime nowUtc, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException("This fixture exercises refresh token rotation only.");

        public Task<bool> TryRotateAsync(
            RefreshTokenSessionId id,
            UserId userId,
            string expectedRefreshTokenHash,
            string newRefreshTokenHash,
            bool rememberMe,
            DateTime rotatedAtUtc,
            DateTime? expiresAtUtc = null,
            CancellationToken cancellationToken = default) {
            UserRefreshTokenSession? session = _sessions.FirstOrDefault(item => item.Id == id);
            if (session is null || session.UserId != userId || !session.IsActive ||
                !string.Equals(session.RefreshTokenHash, expectedRefreshTokenHash, StringComparison.Ordinal)) {
                return Task.FromResult(result: false);
            }

            session.Rotate(newRefreshTokenHash, rememberMe, rotatedAtUtc, TimeSpan.Zero, expiresAtUtc);
            return Task.FromResult(result: true);
        }

        public Task RevokeAllAsync(UserId userId, DateTime revokedAtUtc, CancellationToken cancellationToken = default) {
            foreach (UserRefreshTokenSession session in _sessions.Where(session => session.UserId == userId && session.IsActive)) {
                session.Revoke(revokedAtUtc);
            }

            return Task.CompletedTask;
        }

        public Task RevokeByIdAsync(
            RefreshTokenSessionId id,
            UserId userId,
            DateTime revokedAtUtc,
            CancellationToken cancellationToken = default) {
            _sessions.FirstOrDefault(session => session.Id == id && session.UserId == userId)?.Revoke(revokedAtUtc);
            return Task.CompletedTask;
        }

        public Task RevokeOtherByIdAsync(
            RefreshTokenSessionId id,
            UserId userId,
            RefreshTokenSessionId currentSessionId,
            DateTime revokedAtUtc,
            CancellationToken cancellationToken = default) {
            bool currentIsActive = _sessions.Any(session =>
                session.Id == currentSessionId && session.UserId == userId && session.IsActive);
            if (currentIsActive) {
                _sessions.FirstOrDefault(session =>
                    session.Id == id && session.Id != currentSessionId && session.UserId == userId)?.Revoke(revokedAtUtc);
            }
            return Task.CompletedTask;
        }

        public Task RevokeAllOtherAsync(
            UserId userId,
            RefreshTokenSessionId currentSessionId,
            DateTime revokedAtUtc,
            CancellationToken cancellationToken = default) {
            bool currentIsActive = _sessions.Any(session =>
                session.Id == currentSessionId && session.UserId == userId && session.IsActive);
            if (currentIsActive) {
                foreach (UserRefreshTokenSession session in _sessions.Where(session =>
                    session.UserId == userId && session.Id != currentSessionId && session.IsActive)) {
                    session.Revoke(revokedAtUtc);
                }
            }
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakePasswordHasher : IPasswordHasher {
        public string Hash(string password) => $"hashed:{password}";
        public bool Verify(string password, string hashedPassword) => string.Equals(hashedPassword, $"hashed:{password}", StringComparison.Ordinal);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeAuthenticationTokenService : IAuthenticationTokenService {
        public int IssueFromPrincipalCallCount { get; private set; }
        public bool LastRememberMe { get; private set; }
        public bool RotationSucceeds { get; init; } = true;

        public Task<IssuedAuthenticationTokens> IssueFromPrincipalAsync(
            UserAuthenticationPrincipalModel principal,
            CancellationToken cancellationToken,
            AuthenticationClientContext? clientContext = null,
            bool rememberMe = false) {
            IssueFromPrincipalCallCount++;
            LastRememberMe = rememberMe;
            return Task.FromResult(new IssuedAuthenticationTokens("new-access-token", "new-refresh-token"));
        }

        public Task<IssuedAuthenticationTokens?> RotateFromPrincipalAsync(
            UserAuthenticationPrincipalModel principal,
            RefreshTokenSessionId refreshSessionId,
            string expectedRefreshTokenHash,
            bool rememberMe,
            CancellationToken cancellationToken) {
            IssueFromPrincipalCallCount++;
            LastRememberMe = rememberMe;
            return Task.FromResult<IssuedAuthenticationTokens?>(RotationSucceeds
                ? new IssuedAuthenticationTokens("new-access-token", "new-refresh-token")
                : null);
        }

    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider(DateTime? utcNow = null) : TimeProvider {
        private readonly DateTimeOffset _utcNow = new(utcNow ?? new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc));

        public override DateTimeOffset GetUtcNow() => _utcNow;
    }
}
