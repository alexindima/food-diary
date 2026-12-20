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
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class PasskeyCommandTests {
    private readonly IPasskeyProvider _provider = Substitute.For<IPasskeyProvider>();
    private readonly IPasskeyStore _store = Substitute.For<IPasskeyStore>();
    private readonly IRefreshTokenSessionReadRepository _sessions = Substitute.For<IRefreshTokenSessionReadRepository>();
    private readonly TimeProvider _clock = Substitute.For<TimeProvider>();
    private readonly UserId _owner = new(Guid.NewGuid());
    private readonly DateTime _now = new(2030, 1, 2, 10, 0, 0, DateTimeKind.Utc);

    public PasskeyCommandTests() {
        _clock.GetUtcNow().Returns(new DateTimeOffset(_now));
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
        var handler = new RevokePasskeyCommandHandler(new PasskeyCeremonyService(_provider, _store, _sessions, _clock), _store);
        var request = new RevokePasskeyCommand(new PasskeyRegistration(_owner, sessionId.Value), id);

        Result result = await handler.Handle(request, CancellationToken.None);

        Assert.Equal(accepted, result.IsSuccess);
        await _store.Received(accepted ? 1 : 0).TryRemoveAsync(_owner, id, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SessionRevokedBeforeLock_BlocksBothMutations() {
        var owner = new PasskeyRegistration(_owner, Guid.NewGuid());
        var ceremony = new PasskeyCeremonyService(_provider, _store, _sessions, _clock);
        var register = new RegisterPasskeyCommandHandler(ceremony, _provider, _store, _clock);
        var revoke = new RevokePasskeyCommandHandler(ceremony, _store);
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
        IUserAuthenticationIdentityService principal = Substitute.For<IUserAuthenticationIdentityService>();
        IAuthenticationTokenService tokens = Substitute.For<IAuthenticationTokenService>();
        var handler = new LoginWithPasskeyCommandHandler(new PasskeyCeremonyService(_provider, _store, _sessions, _clock),
            _provider, _store, principal, tokens, _clock);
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
        Assert.Empty(principal.ReceivedCalls());
        Assert.Empty(tokens.ReceivedCalls());
    }
}
