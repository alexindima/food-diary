using FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailMessagePage;
using FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailMessages;
using FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailUnreadSummary;
using FoodDiary.MailInbox.Application.Messages.Commands.MarkInboundMailMessageRead;
using FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailMessageDetails;
using FoodDiary.MailInbox.Presentation.Controllers;
using FoodDiary.MailInbox.Presentation.Features.Messages.Mappings;
using FoodDiary.MailInbox.Presentation.Features.Messages.Requests;
using FoodDiary.MailInbox.Presentation.Features.Messages.Responses;
using FoodDiary.MailInbox.Presentation.Filters;
using FoodDiary.MailInbox.Presentation.Options;
using FoodDiary.MailInbox.Presentation.Responses;
using FoodDiary.MailInbox.Presentation.Security;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace FoodDiary.MailInbox.Presentation.Features.Messages;

[Route("api/mail-inbox/messages")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class MailInboxMessagesController(
    ISender sender,
    IOptions<MailInboxHttpOptions> options) : AuthorizedMailInboxEndpointBase(sender) {
    [HttpGet("unread-summary")]
    [RequireMailInboxPermission(MailInboxPermission.Metadata)]
    [ServiceFilter(typeof(MailInboxMessageMetadataConcurrencyFilter))]
    [ProducesResponseType<InboundMailUnreadSummaryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status503ServiceUnavailable)]
    public Task<IActionResult> GetUnreadSummary([FromQuery] string[]? mailboxes, [FromQuery] string[]? excludeRecipients) =>
        ExecuteMetadataOperationAsync(cancellationToken => HandleOk(
            new GetInboundMailUnreadSummaryQuery(mailboxes ?? [], excludeRecipients ?? []),
            static summary => new InboundMailUnreadSummaryHttpResponse(summary.TotalUnread, summary.CommonUnread, summary.ByMailbox),
            cancellationToken));

    [HttpGet("page")]
    [RequireMailInboxPermission(MailInboxPermission.Metadata)]
    [ServiceFilter(typeof(MailInboxMessageMetadataConcurrencyFilter))]
    [ProducesResponseType<InboundMailMessagePageHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status503ServiceUnavailable)]
    public Task<IActionResult> GetPage([FromQuery] GetInboundMailMessagePageHttpQuery query) =>
        ExecuteMetadataOperationAsync(cancellationToken => HandleOk(
            new GetInboundMailMessagePageQuery(
                query.Page, query.Limit, query.Recipient, query.Category, query.Unread, query.FromUtc, query.ToUtc, query.Search, query.FromAddress, query.Id, query.ExcludeRecipients, query.Sort),
            static value => new InboundMailMessagePageHttpResponse(value.Items.ToHttpResponse(), value.TotalItems, value.UnreadCount, value.ReadCount), cancellationToken));

    [HttpGet]
    [RequireMailInboxPermission(MailInboxPermission.Metadata)]
    [ServiceFilter(typeof(MailInboxMessageMetadataConcurrencyFilter))]
    [ProducesResponseType<IReadOnlyList<InboundMailMessageSummaryHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status503ServiceUnavailable)]
    public Task<IActionResult> Get([FromQuery] GetInboundMailMessagesHttpQuery query) =>
        ExecuteMetadataOperationAsync(
            cancellationToken => HandleOk(
                new GetInboundMailMessagesQuery(
                    query.Limit ?? 50, query.Recipient, query.Category, query.Unread),
                static value => value.ToHttpResponse(),
                cancellationToken));

    [HttpGet("{id:guid}")]
    [RequireMailInboxPermission(MailInboxPermission.Content)]
    [ServiceFilter(typeof(MailInboxMessageDetailConcurrencyFilter))]
    [ProducesResponseType<InboundMailMessageDetailsHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status503ServiceUnavailable)]
    public Task<IActionResult> GetById(Guid id) =>
        ExecuteDetailOperationAsync(
            cancellationToken => HandleOk(
                new GetInboundMailMessageDetailsQuery(id),
                static value => value.ToHttpResponse(),
                cancellationToken));

    [HttpPost("{id:guid}/read")]
    [RequireMailInboxPermission(MailInboxPermission.State)]
    [ServiceFilter(typeof(MailInboxMessageMetadataConcurrencyFilter))]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<MailInboxApiErrorHttpResponse>(StatusCodes.Status503ServiceUnavailable)]
    public Task<IActionResult> MarkRead(Guid id) =>
        ExecuteMetadataOperationAsync(
            cancellationToken => HandleNoContent(
                new MarkInboundMailMessageReadCommand(id),
                cancellationToken));

    private async Task<IActionResult> ExecuteDetailOperationAsync(
        Func<CancellationToken, Task<IActionResult>> operation) {
        using var timeoutSource = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        timeoutSource.CancelAfter(options.Value.MessageDetailExecutionTimeout);

        try {
            return await operation(timeoutSource.Token);
        } catch (OperationCanceledException) when (!HttpContext.RequestAborted.IsCancellationRequested) {
            return StatusCode(
                StatusCodes.Status503ServiceUnavailable,
                new MailInboxApiErrorHttpResponse(
                    "MailInbox.MessageDetailTimedOut",
                    "Message detail operation timed out.",
                    HttpContext.TraceIdentifier));
        }
    }

    private async Task<IActionResult> ExecuteMetadataOperationAsync(
        Func<CancellationToken, Task<IActionResult>> operation) {
        using var timeoutSource = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        timeoutSource.CancelAfter(options.Value.MessageMetadataExecutionTimeout);

        try {
            return await operation(timeoutSource.Token);
        } catch (OperationCanceledException) when (!HttpContext.RequestAborted.IsCancellationRequested) {
            return StatusCode(
                StatusCodes.Status503ServiceUnavailable,
                new MailInboxApiErrorHttpResponse(
                    "MailInbox.MessageMetadataTimedOut",
                    "Message metadata operation timed out.",
                    HttpContext.TraceIdentifier));
        }
    }
}
