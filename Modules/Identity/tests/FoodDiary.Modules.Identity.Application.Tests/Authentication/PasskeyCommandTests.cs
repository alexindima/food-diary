using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithPasskey;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RegisterPasskey;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokePasskey;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class PasskeyCommandTests {
    private readonly IPasskeyProvider _provider = Substitute.For<IPasskeyProvider>();
    private readonly IPasskeyStore _store = Substitute.For<IPasskeyStore>();
    private readonly IRefreshTokenSessionReadRepository _sessions = Substitute.For<IRefreshTokenSessionReadRepository>();
    private readonly IUserAuthenticationIdentityService _users = Substitute.For<IUserAuthenticationIdentityService>();
    private readonly PasskeyCeremonyService _ceremony;
    private readonly TimeProvider _clock = Substitute.For<TimeProvider>();
    private readonly UserId _owner = new(Guid.NewGuid());
    private readonly DateTime _now = new(2030, 1, 2, 10, 0, 0, DateTimeKind.Utc);

    public PasskeyCommandTests() {
        _clock.GetUtcNow().Returns(new DateTimeOffset(_now));
        _ceremony = new PasskeyCeremonyService(_provider, _store, _sessions, _users, _clock);
    }

    [Theory]
    [InlineData(0, false, false, true)]
    [InlineData(9, false, false, true)]
    [InlineData(10, false, false, false)]
    [InlineData(-1, false, false, false)]
    [InlineData(1, true, false, false)]
    [InlineData(1, false, true, false)]
    public async Task Revocation_RequiresRecentBrowserLoginForThisAccount(int age, bool otherOwner, bool bearer, bool accepted) {
        var sessionId = new RefreshTokenSessionId(Guid.NewGuid());
        DateTime created = _now.AddMinutes(-age);
        var session = UserRefreshTokenSession.Create(sessionId, otherOwner ? new UserId(Guid.NewGuid()) : _owner,
            "hash", rememberMe: false, "google", ipAddress: null, userAgent: null, created, created.AddDays(1));
        if (!bearer) {
            session.ConvertToBrowserSession("proof", 1, created);
        }
        _store.TryLockSessionAsync(_owner, sessionId.Value, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        _sessions.GetByIdAsync(sessionId, Arg.Any<CancellationToken>()).Returns(session);
        var id = Guid.NewGuid();
        var handler = new RevokePasskeyCommandHandler(_ceremony, _store);
        var request = new RevokePasskeyCommand(new PasskeyRegistration(_owner, sessionId.Value), id);

        Result result = await handler.Handle(request, CancellationToken.None);

        Assert.Equal(accepted, result.IsSuccess);
        await _store.Received(accepted ? 1 : 0).TryRemoveAsync(_owner, id, Arg.Any<CancellationToken>());
        Assert.Empty(_users.ReceivedCalls());
    }

    [Fact]
    public async Task FacebookRegistration_ChecksLocalEmailConfirmationBeforeConsumingTheChallengeAsync() {
        using var source = new CancellationTokenSource();
        CancellationToken ct = source.Token;
        var user = User.Create("owner@example.test", "hash");
        var sessionId = new RefreshTokenSessionId(Guid.NewGuid());
        DateTime created = _now.AddMinutes(-9);
        var session = UserRefreshTokenSession.Create(sessionId, user.Id, "hash", rememberMe: true,
            "facebook", ipAddress: null, userAgent: null, created, created.AddDays(1));
        session.ConvertToBrowserSession("proof", user.SecurityVersion, created);
        _sessions.GetByIdAsync(sessionId, ct).Returns(session);
        _store.TryLockSessionAsync(user.Id, sessionId.Value, ct).Returns(returnThis: true);
        UserAuthenticationPrincipalModel pending = UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, _now);
        user.SetEmailConfirmed(isConfirmed: true);
        UserAuthenticationPrincipalModel verified = UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, _now);
        _users.GetAuthenticationPrincipalAsync(user.Id, _now, ct).Returns(Result.Success(pending), Result.Success(verified));
        var owner = new PasskeyRegistration(user.Id, sessionId.Value);
        var proof = new PasskeyProof("https://fooddiary.club", "state", "{}");
        var challenge = new PasskeyChallengeState(Guid.NewGuid(), "{}");
        var handler = new RegisterPasskeyCommandHandler(_ceremony, _provider, _store, _clock);
        var command = new RegisterPasskeyCommand(owner, proof, "Laptop");

        ResultAssert.Failure(await handler.Handle(command, ct), IdentityErrors.PasskeyReauthenticationRequired.Code);
        Assert.Empty(_provider.ReceivedCalls());
        await _store.DidNotReceive().TryConsumeChallengeAsync(Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
        await _store.DidNotReceive().TryAddAsync(Arg.Any<StoredPasskey>(), Arg.Any<CancellationToken>());

        _provider.ReadChallenge(proof, owner).Returns(challenge);
        _store.TryConsumeChallengeAsync(challenge.Id, _now, ct).Returns(returnThis: true);
        _provider.VerifyRegistrationAsync(proof, challenge, ct).Returns(new RegisteredPasskey("AQ", [1], 0));
        _store.TryAddAsync(Arg.Any<StoredPasskey>(), ct).Returns(returnThis: true);

        ResultAssert.Success(await handler.Handle(command, ct));
        await _users.Received(2).GetAuthenticationPrincipalAsync(user.Id, _now, ct);
        await _store.Received(1).TryAddAsync(Arg.Is<StoredPasskey>(key => key.UserId == user.Id && key.CredentialId == "AQ"), ct);
    }

    [Theory]
    [InlineData("facebook", 10, false, 0)]
    [InlineData("facebook", 1, false, 1)]
    [InlineData("google", 1, true, 0)]
    [InlineData("admin-sso", 1, false, 0)]
    public async Task StalePrivilegedOrDeletedAccounts_CannotManageKeysAsync(string provider, int age, bool admin, int expectedLookups) {
        var sessionId = new RefreshTokenSessionId(Guid.NewGuid());
        DateTime created = _now.AddMinutes(-age);
        var session = UserRefreshTokenSession.Create(sessionId, _owner, "hash", rememberMe: false,
            provider, ipAddress: null, userAgent: null, created, created.AddDays(1));
        session.ConvertToBrowserSession("proof", 1, created);
        if (admin) {
            session.GrantAdminAccess(_now.AddMinutes(5));
        }
        _sessions.GetByIdAsync(sessionId, CancellationToken.None).Returns(session);
        _users.GetAuthenticationPrincipalAsync(_owner, _now, CancellationToken.None)
            .Returns(Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.AccountDeleted));

        Assert.False(await _ceremony.IsRecentAsync(new PasskeyRegistration(_owner, sessionId.Value), CancellationToken.None));
        await _users.Received(expectedLookups).GetAuthenticationPrincipalAsync(_owner, _now, CancellationToken.None);
    }

    [Fact]
    public async Task SessionRevokedBeforeLock_BlocksBothMutations() {
        var owner = new PasskeyRegistration(_owner, Guid.NewGuid());
        var register = new RegisterPasskeyCommandHandler(_ceremony, _provider, _store, _clock);
        var revoke = new RevokePasskeyCommandHandler(_ceremony, _store);
        var proof = new PasskeyProof("https://fooddiary.club", "state", "{}");

        Result add = await register.Handle(new RegisterPasskeyCommand(owner, proof, "Key"), CancellationToken.None);
        Result remove = await revoke.Handle(new RevokePasskeyCommand(owner, Guid.NewGuid()), CancellationToken.None);

        Assert.Equal("Authentication.PasskeyReauthenticationRequired", add.Error.Code);
        Assert.Equal(add.Error.Code, remove.Error.Code);
        await _store.Received(2).TryLockSessionAsync(_owner, owner.SessionId, Arg.Any<CancellationToken>());
        Assert.Empty(_provider.ReceivedCalls());
        Assert.Empty(_sessions.ReceivedCalls());
    }

    [Theory]
    [InlineData(false, true, true, false)]
    [InlineData(true, false, true, false)]
    [InlineData(true, true, false, false)]
    [InlineData(true, true, true, true)]
    public async Task Login_RejectsReplayInvalidProofRevokedKeyOrDifferentAccount(
        bool liveChallenge, bool validSignature, bool liveCredential, bool differentAccount) {
        IAuthenticationTokenService tokens = Substitute.For<IAuthenticationTokenService>();
        var handler = new LoginWithPasskeyCommandHandler(_ceremony, _provider, _store, _users, tokens, _clock);
        var proof = new PasskeyProof("https://fooddiary.club", "state", "response");
        var challenge = new PasskeyChallengeState(Guid.NewGuid(), "{}");
        var key = new StoredPasskey(Guid.NewGuid(), _owner, "AQ", [1], 1, "Test", _now, LastUsedAtUtc: null);
        _provider.ReadChallenge(proof, owner: null).Returns(challenge);
        _store.TryConsumeChallengeAsync(challenge.Id, _now, Arg.Any<CancellationToken>()).Returns(liveChallenge);
        _provider.ReadCredentialId(proof.CredentialJson).Returns(key.CredentialId);
        _store.GetByCredentialIdAsync(key.CredentialId, Arg.Any<CancellationToken>()).Returns(key);
        _provider.VerifyLoginAsync(proof, challenge, key, Arg.Any<CancellationToken>()).Returns(validSignature ? 2u : (uint?)null);
        _store.TryUpdateUsageAsync(key, 2, _now, Arg.Any<CancellationToken>()).Returns(liveCredential);
        var client = new AuthenticationClientContext("passkey", IpAddress: null, UserAgent: null, CredentialKind: AuthenticationCredentialKind.Browser);
        var request = new LoginWithPasskeyCommand(proof, client, RememberMe: false, differentAccount ? Guid.NewGuid() : _owner.Value);

        Result<AuthenticationModel> result = await handler.Handle(request, CancellationToken.None);

        ResultAssert.Failure(result, differentAccount ? "Authentication.ReauthenticationAccountMismatch" : "Authentication.InvalidPasskey");
        Assert.Empty(_users.ReceivedCalls());
        Assert.Empty(tokens.ReceivedCalls());
    }
}
