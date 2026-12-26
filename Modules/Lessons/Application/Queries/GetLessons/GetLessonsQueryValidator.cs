using FluentValidation;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Lessons.Application.Queries.GetLessons;

public sealed class GetLessonsQueryValidator : AbstractValidator<GetLessonsQuery> {
    public GetLessonsQueryValidator() {
        RuleFor(x => x.UserId)
            .NotEmpty()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("User ID is required.");

        RuleFor(x => x.Category)
            .Must(value => string.IsNullOrWhiteSpace(value) || LessonCategory.TryParse(value, out _))
            .WithMessage("Invalid lesson category.");
        RuleFor(x => x.Search).MaximumLength(200);
        RuleFor(x => x.Page).InclusiveBetween(PaginationPolicy.DefaultPage, PaginationPolicy.MaxPageNumber);
        RuleFor(x => x.PageSize).InclusiveBetween(1, PaginationPolicy.MaxPageSize);
    }
}
