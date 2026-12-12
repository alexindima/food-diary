using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;

public sealed record CleanupAdminMcpDraftsCommand(DateTimeOffset ExpiredOnOrBeforeUtc, int BatchSize, int MaxBatches) : IRequest<int>, IIndependentlyCommittedRequest;
