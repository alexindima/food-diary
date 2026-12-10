using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessageDetails;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessagePage;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpInboxMessage;
using FoodDiary.Modules.Admin.Application.Queries.ListAdminMcpInboxMessages;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpInboxMessage;
using FoodDiary.Modules.Admin.Contracts.Queries.ListAdminMcpInboxMessages;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpInboxTests {
    [Fact]
    public async Task List_ForwardsInboxFiltersAndReturnsHeaders() {
        using var cancellation = new CancellationTokenSource();
        var request = new ListAdminMcpInboxMessagesQuery(2, 10, "admin@example.test", "bug", "sender@example.test", Unread: true,
            DateTimeOffset.UnixEpoch, DateTimeOffset.UnixEpoch.AddDays(1));
        var inner = new GetAdminMailInboxMessagePageQuery(2, 10, request.Recipient, Unread: true,
            FromUtc: request.FromUtc, ToUtc: request.ToUtc, Search: "bug", FromAddress: request.FromAddress);
        var item = new AdminMailInboxMessageSummaryModel(Guid.NewGuid(), request.FromAddress, [request.Recipient!],
            "Bug report", "general", "received", ReadAtUtc: null, DateTimeOffset.UnixEpoch);
        ISender sender = Substitute.For<ISender>();
        sender.Send(inner, cancellation.Token).Returns(Result.Success(new AdminMailInboxMessagePageModel([item], 21)));

        AdminMcpInboxMessagePage page = ResultAssert.Success(
            await new ListAdminMcpInboxMessagesQueryHandler(sender).Handle(request, cancellation.Token));
        AdminMcpInboxMessageSummary message = Assert.Single(page.Items);

        Assert.Multiple(
            () => Assert.Equal(21, page.TotalItems),
            () => Assert.Equal(item.Id, message.Id),
            () => Assert.Equal(item.FromAddress, message.FromAddress),
            () => Assert.Equal(item.Subject, message.Subject),
            () => Assert.Null(message.ReadAtUtc));
        await sender.Received(1).Send(inner, cancellation.Token);
    }

    [Fact]
    public async Task Detail_ConvertsHtmlOnlyMessageToPlainTextThroughReadQuery() {
        using var cancellation = new CancellationTokenSource();
        var inner = new GetAdminMailInboxMessageDetailsQuery(Guid.NewGuid());
        var source = new AdminMailInboxMessageDetailsModel(inner.Id, "transport-id", "header@example.test", ["admin@example.test"],
            "Bug report", TextBody: null, HtmlBody: "<p>Bug &amp; report <a href=\"https://example.test/\">details</a></p>",
            RawMime: "private MIME", "general", "received", ReadAtUtc: null, DateTimeOffset.UnixEpoch, ContentPurgedAtUtc: null,
            ReplyAddress: new AdminMailReplyAddressModel("admin@example.test", "reply@example.test"));
        ISender sender = Substitute.For<ISender>();
        sender.Send(inner, cancellation.Token).Returns(Result.Success(source));

        AdminMcpInboxMessage message = ResultAssert.Success(await new GetAdminMcpInboxMessageQueryHandler(sender)
            .Handle(new GetAdminMcpInboxMessageQuery(inner.Id, 0), cancellation.Token));

        Assert.Multiple(
            () => Assert.Equal("Bug & report details", Assert.IsType<string>(message.TextBody).Trim()),
            () => Assert.Equal("reply@example.test", message.ReplyToAddress),
            () => Assert.Null(message.Summary.ReadAtUtc),
            () => Assert.Null(message.NextTextOffset));
        await sender.Received(1).Send(inner, cancellation.Token);
        Assert.Single(sender.ReceivedCalls());
    }

    [Fact]
    public async Task Detail_ContinuesLongTextAcrossCharacterBoundary() {
        string body = new string('x', 15_999) + "\U0001f4e8" + "end";
        var inner = new GetAdminMailInboxMessageDetailsQuery(Guid.NewGuid());
        var source = new AdminMailInboxMessageDetailsModel(inner.Id, MessageId: null, FromAddress: null, [], Subject: null, body,
            HtmlBody: null, RawMime: null, "general", "received", ReadAtUtc: null, DateTimeOffset.UnixEpoch, ContentPurgedAtUtc: null);
        ISender sender = Substitute.For<ISender>();
        sender.Send(inner, CancellationToken.None).Returns(Result.Success(source));
        var handler = new GetAdminMcpInboxMessageQueryHandler(sender);

        AdminMcpInboxMessage first = ResultAssert.Success(await handler.Handle(new GetAdminMcpInboxMessageQuery(inner.Id, 0), CancellationToken.None));
        int next = Assert.IsType<int>(first.NextTextOffset);
        AdminMcpInboxMessage second = ResultAssert.Success(await handler.Handle(new GetAdminMcpInboxMessageQuery(inner.Id, next), CancellationToken.None));

        Assert.Equal(15_999, next);
        Assert.Equal(body, first.TextBody + second.TextBody);
        Assert.Null(second.NextTextOffset);
        ResultAssert.Failure(await handler.Handle(new GetAdminMcpInboxMessageQuery(inner.Id, next + 1), CancellationToken.None), "Validation.Invalid");
    }
}
