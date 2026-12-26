using FoodDiary.Modules.Lessons.Application.Commands.MarkLessonRead;
using FoodDiary.Modules.Lessons.Application.Models;
using FoodDiary.Modules.Lessons.Application.Queries.GetLessonById;
using FoodDiary.Modules.Lessons.Application.Queries.GetLessons;
using FoodDiary.Modules.Lessons.Presentation.Responses;
using FoodDiary.Modules.Lessons.Presentation.Requests;

namespace FoodDiary.Modules.Lessons.Presentation.Mappings;

public static class LessonHttpMappings {
    extension(Guid userId) {
        public GetLessonsQuery ToQuery(GetLessonsHttpQuery query) =>
            new(userId, query.Locale, query.CategoryKey ?? query.Category, query.Difficulty, query.Search,
                query.Sort, query.Page, query.Limit, query.UnreadOnly, query.SeparateNext);
        public GetLessonByIdQuery ToGetByIdQuery(Guid lessonId) =>
            new(userId, lessonId);
        public MarkLessonReadCommand ToMarkReadCommand(Guid lessonId) =>
            new(userId, lessonId);
    }

    extension(LessonPageModel model) {
        public LessonPageHttpResponse ToHttpResponse() =>
            new(
                model.Items.Select(ToSummaryResponse).ToList(),
                model.Page,
                model.PageSize,
                model.TotalCount,
                model.TotalPages,
                model.TotalLessonCount,
                model.ReadLessonCount,
                model.AvailableCategories) {
                CategoryProgress = model.CategoryProgress.Select(item => new LessonCategoryProgressHttpResponse(
                    item.Category, item.Label, item.Icon, item.Color, item.TotalCount, item.ReadCount)).ToList(),
                NextLesson = model.NextLesson is null ? null : ToSummaryResponse(model.NextLesson),
            };
    }

    private static LessonSummaryHttpResponse ToSummaryResponse(LessonSummaryModel model) =>
        new(model.Id, model.Title, model.Summary, model.Category, model.Difficulty, model.EstimatedReadMinutes, model.IsRead);

    extension(LessonDetailModel model) {
        public LessonDetailHttpResponse ToHttpResponse() =>
                new(model.Id, model.Title, model.Content, model.Summary, model.Category,
                    model.Difficulty, model.EstimatedReadMinutes, model.IsRead, model.CategoryLabel);
    }
}
