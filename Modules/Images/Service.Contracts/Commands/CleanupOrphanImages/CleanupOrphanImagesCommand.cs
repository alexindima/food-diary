using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
namespace FoodDiary.Modules.Images.Service.Contracts.Commands.CleanupOrphanImages;
/// <summary>Scans all eligible candidates in bounded pages and reports all outcomes.</summary>
public sealed record CleanupOrphanImagesCommand(DateTime OlderThanUtc, int BatchSize) : IRequest<ImageCleanupResult>, IIndependentlyCommittedRequest;
