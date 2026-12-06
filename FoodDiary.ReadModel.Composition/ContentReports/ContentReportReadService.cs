using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecipeCommunity.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.ContentReports.Domain.Entities;
using FoodDiary.Modules.ContentReports.Domain.Contracts.Enums;
using FoodDiary.Modules.ContentReports.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.ContentReports.Contracts.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.ContentReports.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.ContentReports;

public sealed class ContentReportReadService(ICompositionReadContext context)
    : IContentReportReadModelRepository, IContentReportTargetReadService {

    public Task<bool> IsReportableAsync(
        UserId reporterUserId,
        ReportTarget target,
        CancellationToken cancellationToken = default) =>
        target.Kind switch {
            ReportTargetType.Recipe => context.Recipes.AsNoTracking().AnyAsync(
                recipe => recipe.Id == new RecipeId(target.Id)
                    && (recipe.Visibility == Visibility.Public || recipe.UserId == reporterUserId),
                cancellationToken),
            ReportTargetType.Comment => context.RecipeComments.AsNoTracking().AnyAsync(
                comment => comment.Id == new RecipeCommentId(target.Id)
                    && context.Recipes.AsNoTracking().Any(recipe => recipe.Id == comment.RecipeId && (recipe.Visibility == Visibility.Public || recipe.UserId == reporterUserId)),
                cancellationToken),
            _ => Task.FromResult(false),
        };

    public async Task<(IReadOnlyList<ContentReportAdminReadModel> Items, int Total)> GetPagedAdminReadModelsAsync(
        ReportStatus? status,
        int page,
        int limit,
        CancellationToken cancellationToken = default, ContentReportAdminFilter? filter = null) {
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);
        IQueryable<ContentReport> query = context.ContentReports.AsNoTracking();

        if (status.HasValue) {
            query = query.AsNoTracking().Where(r => r.Status == status.Value);
        }

        if (filter?.FromUtc is { } from) { query = query.AsNoTracking().Where(report => report.CreatedOnUtc >= from); }
        if (filter?.ToUtc is { } to) { query = query.AsNoTracking().Where(report => report.CreatedOnUtc < to); }
        if (filter?.ReporterId is { } reporter) { query = query.AsNoTracking().Where(report => report.UserId == new UserId(reporter)); }
        if (filter?.TargetId is { } target) { query = query.AsNoTracking().Where(report => report.TargetId == target); }
        if (Enum.TryParse(filter?.TargetType, out ReportTargetType type)) { query = query.AsNoTracking().Where(report => report.TargetType == type); }

        int total = await query.AsNoTracking().CountAsync(cancellationToken);

        IOrderedQueryable<ContentReport> ordered = filter?.Sort switch {
            "reason-asc" => query.OrderBy(item => item.Reason),
            "reason-desc" => query.OrderByDescending(item => item.Reason),
            "status-asc" => query.OrderBy(item => item.Status),
            "status-desc" => query.OrderByDescending(item => item.Status),
            "created-asc" => query.OrderBy(item => item.CreatedOnUtc),
            "created-desc" => query.OrderByDescending(item => item.CreatedOnUtc),
            "reviewed-asc" => query.OrderBy(item => item.ReviewedAtUtc == null).ThenBy(item => item.ReviewedAtUtc),
            "reviewed-desc" => query.OrderBy(item => item.ReviewedAtUtc == null).ThenByDescending(item => item.ReviewedAtUtc),
            _ => query.OrderByDescending(item => item.CreatedOnUtc),
        };
        List<ContentReportAdminReadModel> items = await ordered
            .ThenByDescending(item => item.Id)
            .AsNoTracking()
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .Select(r => new ContentReportAdminReadModel(
                r.Id.Value,
                r.UserId.Value,
                r.TargetType.ToString(),
                r.TargetId,
                r.Reason,
                r.Status.ToString(),
                r.AdminNote,
                r.CreatedOnUtc,
                r.ReviewedAtUtc,
                r.ReviewedByUserId.HasValue ? r.ReviewedByUserId.Value.Value : null))
            .ToListAsync(cancellationToken);

        RecipeId[] recipeIds = [.. items.Where(item => string.Equals(item.TargetType, nameof(ReportTargetType.Recipe), StringComparison.Ordinal)).Select(item => new RecipeId(item.TargetId))];
        RecipeCommentId[] commentIds = [.. items.Where(item => string.Equals(item.TargetType, nameof(ReportTargetType.Comment), StringComparison.Ordinal)).Select(item => new RecipeCommentId(item.TargetId))];
        Dictionary<Guid, string> titles = await context.Recipes.AsNoTracking().Where(recipe => Enumerable.Contains(recipeIds, recipe.Id))
            .Select(recipe => new { Id = recipe.Id.Value, recipe.Name })
            .ToDictionaryAsync(recipe => recipe.Id, recipe => recipe.Name, cancellationToken);
        Dictionary<Guid, string> excerpts = await context.RecipeComments.AsNoTracking().Where(comment => Enumerable.Contains(commentIds, comment.Id))
            .Select(comment => new { Id = comment.Id.Value, Text = comment.Text.Substring(0, Math.Min(comment.Text.Length, 1000)) })
            .ToDictionaryAsync(comment => comment.Id, comment => comment.Text, cancellationToken);
        return (items.ConvertAll(item => item with { TargetTitle = titles.GetValueOrDefault(item.TargetId), TargetExcerpt = excerpts.GetValueOrDefault(item.TargetId) }), total);
    }

    public async Task<int> CountByStatusAsync(ReportStatus status, CancellationToken cancellationToken = default) {
        return await context.ContentReports
            .AsNoTracking()
            .CountAsync(r => r.Status == status, cancellationToken);
    }
}
