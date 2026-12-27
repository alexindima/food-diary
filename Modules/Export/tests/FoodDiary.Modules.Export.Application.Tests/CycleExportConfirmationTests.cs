using System.Text;
using FoodDiary.Mediator;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Contracts.Queries.GetCurrentCycle;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Application.Commands.ConfirmCycleExport;
using FoodDiary.Modules.Export.Application.Commands.RequestCycleExportCode;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using ResultAssert = FoodDiary.Testing.Assertions.ResultAssert;

namespace FoodDiary.Modules.Export.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class CycleExportConfirmationTests {
    private static readonly DateOnly Start = new(2026, 4, 1);
    private static readonly DateOnly End = Start.AddDays(10);
    private readonly UserId _owner = UserId.New();
    private readonly ISender _sender = Substitute.For<ISender>();
    private readonly ICurrentUserAccessService _access = Substitute.For<ICurrentUserAccessService>();
    private readonly IUserConfirmationProfileReader _profiles = Substitute.For<IUserConfirmationProfileReader>();
    private readonly ICycleExportCodeStore _store = Substitute.For<ICycleExportCodeStore>();
    private readonly ICycleExportCodeDelivery _delivery = Substitute.For<ICycleExportCodeDelivery>();
    private readonly RequestCycleExportCodeCommandHandler _request;
    private readonly ConfirmCycleExportCommandHandler _confirm;
    private UserConfirmationProfile _profile = new(HasPassword: false, "verified@example.test", 123456, "ru", 7);
    private CycleModel? _cycle;
    private Guid _challenge;
    private string _binding = string.Empty;
    private string _code = string.Empty;

    public CycleExportConfirmationTests() {
        _cycle = new CycleModel(Guid.NewGuid(), _owner.Value, CycleTrackingMode.PeriodTracking, CycleConfidence.Learning,
            Start, 28, 5, 14, IsRegular: true, IsOnboardingComplete: true, ShowFertilityEstimates: false,
            DiscreetNotifications: true, "private note", [], [], [], [], Predictions: null);
        _access.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns((Error?)null);
        _sender.Send(Arg.Any<GetCurrentCycleQuery>(), Arg.Any<CancellationToken>()).Returns(_ => Result.Success<CycleModel?>(_cycle));
        _profiles.GetConfirmationProfileAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(_ => Result.Success(_profile));
        _store.TryIssueAsync(_owner.Value, Arg.Any<Guid>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                _challenge = call.ArgAt<Guid>(1);
                _binding = call.ArgAt<string>(2);
                _code = call.ArgAt<string>(3);
                return true;
            });
        _request = new RequestCycleExportCodeCommandHandler(_sender, _access, _profiles, _store, _delivery);
        _confirm = new ConfirmCycleExportCommandHandler(_sender, _access, _profiles, _store);
    }

    [Theory]
    [InlineData("email", "verified@example.test")]
    [InlineData("telegram", "123456")]
    public async Task IssueAndConfirm_UseVerifiedDestinationAndIdenticalProofAsync(string channel, string destination) {
        ConfirmCycleExportCommand command = await IssueAsync(channel);
        await _delivery.Received(1).SendAsync(channel, destination, "ru", command.ConfirmationCode, Start, End, CancellationToken.None);
        FileExportResult file = ResultAssert.Success(await _confirm.Handle(command, CancellationToken.None));
        Assert.Contains("private note", Encoding.UTF8.GetString(file.Content), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("email")]
    [InlineData("telegram")]
    [InlineData("security-version")]
    [InlineData("cycle")]
    [InlineData("owner")]
    [InlineData("from")]
    [InlineData("to")]
    [InlineData("offset")]
    [InlineData("channel")]
    [InlineData("challenge")]
    [InlineData("code")]
    public async Task Confirm_RejectsProofForDifferentExportOrAccountStateAsync(string change) {
        ConfirmCycleExportCommand command = await IssueAsync(change is "telegram" ? "telegram" : "email");
        switch (change) {
            case "email":
                _profile = _profile with { ConfirmedEmail = "replaced@example.test" };
                break;
            case "telegram":
                _profile = _profile with { TelegramUserId = 456789 };
                break;
            case "security-version":
                _profile = _profile with { SecurityVersion = _profile.SecurityVersion + 1 };
                break;
            case "cycle":
                _cycle = _cycle! with { Id = Guid.NewGuid() };
                break;
            case "owner":
                _cycle = _cycle! with { UserId = Guid.NewGuid() };
                command = command with { UserId = _cycle.UserId };
                break;
            case "from":
                command = command with { DateFrom = Start.AddDays(1) };
                break;
            case "to":
                command = command with { DateTo = End.AddDays(1) };
                break;
            case "offset":
                command = command with { TimeZoneOffsetMinutes = 0 };
                break;
            case "channel":
                command = command with { Channel = "telegram" };
                break;
            case "challenge":
                command = command with { ChallengeId = Guid.NewGuid() };
                break;
            case "code":
                command = command with { ConfirmationCode = _code is "000000" ? "000001" : "000000" };
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(change));
        }

        ResultAssert.Failure(await _confirm.Handle(command, CancellationToken.None), "CycleExport.InvalidCode");
    }

    [Theory]
    [InlineData("password", "CycleExport.Unavailable")]
    [InlineData("unverified", "CycleExport.Unavailable")]
    [InlineData("unlinked", "CycleExport.Unavailable")]
    [InlineData("missing", "Cycle.NotFound")]
    [InlineData("unrelated", "Cycle.NotFound")]
    [InlineData("denied", "Access.Denied")]
    public async Task RequestAndConfirm_RecheckAccessBeforeSendingOrConsumingAsync(string change, string errorCode) {
        string channel = change is "unlinked" ? "telegram" : "email";
        ConfirmCycleExportCommand command = await IssueAsync(channel);
        _store.ClearReceivedCalls();
        _delivery.ClearReceivedCalls();
        switch (change) {
            case "password":
                _profile = _profile with { HasPassword = true };
                break;
            case "unverified":
                _profile = _profile with { ConfirmedEmail = null };
                break;
            case "unlinked":
                _profile = _profile with { TelegramUserId = null };
                break;
            case "missing":
                _cycle = null;
                break;
            case "unrelated":
                _cycle = _cycle! with { UserId = Guid.NewGuid() };
                break;
            case "denied":
                _access.EnsureCanAccessAsync(_owner, Arg.Any<CancellationToken>()).Returns(new Error(errorCode, "Denied", ErrorKind.Forbidden));
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(change));
        }

        ResultAssert.Failure(await _request.Handle(Request(channel), CancellationToken.None), errorCode);
        ResultAssert.Failure(await _confirm.Handle(command, CancellationToken.None), errorCode);
        Assert.Empty(_store.ReceivedCalls());
        Assert.Empty(_delivery.ReceivedCalls());
    }

    [Fact]
    public async Task Request_WhenRateLimited_SkipsDeliveryAsync() {
        _store.TryIssueAsync(_owner.Value, Arg.Any<Guid>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(returnThis: false);
        Error error = ResultAssert.Failure(await _request.Handle(Request("email"), CancellationToken.None), "CycleExport.RateLimited");
        Assert.Equal(ErrorKind.RateLimited, error.Kind);
        Assert.Empty(_delivery.ReceivedCalls());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Request_FailedOrCancelledDelivery_RevokesIssuedChallengeWithIndependentTokenAsync(bool cancel) {
        using var source = new CancellationTokenSource();
        _delivery.SendAsync("email", _profile.ConfirmedEmail!, "ru", Arg.Any<string>(), Start, End, source.Token)
            .Returns(async _ => {
                if (!cancel) {
                    return false;
                }
                await source.CancelAsync();
                return await Task.FromCanceled<bool>(source.Token);
            });

        if (cancel) {
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => _request.Handle(Request("email"), source.Token));
        } else {
            ResultAssert.Failure(await _request.Handle(Request("email"), source.Token), "CycleExport.DeliveryFailed");
        }

        Assert.NotEqual(Guid.Empty, _challenge);
        await _store.Received(1).RevokeAsync(_owner.Value, _challenge,
            Arg.Is<CancellationToken>(token => token.CanBeCanceled && !token.IsCancellationRequested && token != source.Token));
    }

    private RequestCycleExportCodeCommand Request(string channel) => new(_owner.Value, Start, End, 180, channel);

    private async Task<ConfirmCycleExportCommand> IssueAsync(string channel) {
        _delivery.SendAsync(channel, Arg.Any<string>(), "ru", Arg.Any<string>(), Start, End, CancellationToken.None).Returns(returnThis: true);
        CycleExportCodeModel result = ResultAssert.Success(await _request.Handle(Request(channel), CancellationToken.None));
        Assert.Multiple(
            () => Assert.NotEqual(Guid.Empty, _challenge),
            () => Assert.Equal(_challenge, result.ChallengeId),
            () => Assert.Equal(300, result.ExpiresInSeconds),
            () => Assert.Equal(60, result.ResendAfterSeconds),
            () => Assert.Matches("^[0-9]{6}$", _code));
        _store.TryConsumeAsync(_owner.Value, _challenge, _binding, _code, CancellationToken.None).Returns(returnThis: true);
        return new ConfirmCycleExportCommand(_owner.Value, Start, End, 180, channel, result.ChallengeId, _code);
    }
}
