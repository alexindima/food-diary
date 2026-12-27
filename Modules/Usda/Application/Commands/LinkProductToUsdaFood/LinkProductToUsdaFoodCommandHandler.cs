using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Usda.Application.Abstractions.Common;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Usda.Domain.Entities;

namespace FoodDiary.Modules.Usda.Application.Commands.LinkProductToUsdaFood;

public sealed class LinkProductToUsdaFoodCommandHandler(
    IUsdaProductLinkService productLinkService,
    IUsdaFoodReadRepository usdaFoodRepository,
    ICurrentUserAccessService currentUserAccessService,
    IUsdaFoodSearchService provider)
    : ICommandHandler<LinkProductToUsdaFoodCommand, Result> {
    public async Task<Result> Handle(
        LinkProductToUsdaFoodCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return Result.Failure(userIdResult.Error);
        }

        var productId = (ProductId)command.ProductId;
        Result<int?> currentLink = await productLinkService.GetLinkedFoodAsync(
            productId, userIdResult.Value, cancellationToken);

        if (currentLink.IsFailure) {
            return Result.Failure(currentLink.Error);
        }

        if (currentLink.Value == command.FdcId) {
            return Result.Success();
        }

        UsdaFood? usdaFood = await usdaFoodRepository.GetByFdcIdAsync(command.FdcId, cancellationToken);
        if (usdaFood is null) {
            UsdaFoodDetailModel? detail = await provider.GetFoodDetailAsync(command.FdcId, cancellationToken);
            if (detail is null || detail.FdcId != command.FdcId) {
                return Result.Failure(UsdaErrors.FoodNotFound(command.FdcId));
            }
        }

        Result linked = await productLinkService.LinkAsync(
            productId,
            userIdResult.Value,
            command.FdcId,
            command.ExpectedRevision,
            cancellationToken);
        if (linked.IsFailure) {
            return linked;
        }

        return Result.Success();
    }
}
