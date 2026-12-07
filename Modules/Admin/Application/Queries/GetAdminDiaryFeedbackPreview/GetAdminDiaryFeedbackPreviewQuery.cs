using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminDiaryFeedbackPreview;

public sealed record GetAdminDiaryFeedbackPreviewQuery(Guid UserId) : IQuery<Result<AdminDiaryFeedbackPreview>>;
