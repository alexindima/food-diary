using FluentValidation;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxUnreadSummary;

public sealed class GetAdminMailInboxUnreadSummaryQueryValidator : AbstractValidator<GetAdminMailInboxUnreadSummaryQuery> {
    public GetAdminMailInboxUnreadSummaryQueryValidator() {
        RuleFor(query => query.Mailboxes).Must(addresses => addresses.Length <= 10);
        RuleFor(query => query.ExcludeRecipients).Must(addresses => addresses.Length <= 10);
        RuleForEach(query => query.Mailboxes).NotEmpty().MaximumLength(320);
        RuleForEach(query => query.ExcludeRecipients).NotEmpty().MaximumLength(320);
    }
}
