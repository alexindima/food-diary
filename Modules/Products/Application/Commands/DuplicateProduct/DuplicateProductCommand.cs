using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Models;

namespace FoodDiary.Modules.Products.Application.Commands.DuplicateProduct;

public sealed record DuplicateProductCommand(
    Guid? UserId,
    Guid ProductId) : ICommand<Result<ProductModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
