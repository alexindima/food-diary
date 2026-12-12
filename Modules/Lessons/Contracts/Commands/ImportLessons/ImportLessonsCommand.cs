using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Lessons.Contracts.Common;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Lessons.Contracts.Commands.ImportLessons;

public sealed record ImportLessonsCommand(
    IReadOnlyList<LessonAdministrationItem> Items) : IRequest<Result<IReadOnlyList<LessonAdminReadModel>>>, IStagedCommand;
