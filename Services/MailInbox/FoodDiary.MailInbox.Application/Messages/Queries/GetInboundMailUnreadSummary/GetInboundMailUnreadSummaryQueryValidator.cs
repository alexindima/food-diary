using FluentValidation;

namespace FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailUnreadSummary;

public sealed class GetInboundMailUnreadSummaryQueryValidator : AbstractValidator<GetInboundMailUnreadSummaryQuery> {
    public GetInboundMailUnreadSummaryQueryValidator() {
        RuleFor(query => query.Mailboxes).Must(addresses => addresses.Length <= 10);
        RuleFor(query => query.ExcludeRecipients).Must(addresses => addresses.Length <= 10);
        RuleForEach(query => query.Mailboxes).NotEmpty().MaximumLength(320);
        RuleForEach(query => query.ExcludeRecipients).NotEmpty().MaximumLength(320);
    }
}
