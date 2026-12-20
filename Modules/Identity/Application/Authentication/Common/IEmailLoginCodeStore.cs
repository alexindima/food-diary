using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Identity.Application.Authentication.Common;

public interface IEmailLoginCodeStore : IWriteCapability {
    [RequiresTransaction]
    Task<bool> TryIssueAsync(EmailLoginProof proof, CancellationToken cancellationToken);
    Task<EmailLoginProof?> FindActiveAsync(string email, CancellationToken cancellationToken);
    Task RecordFailureAsync(EmailLoginProof proof, CancellationToken cancellationToken);
    [RequiresTransaction]
    Task<bool> TryConsumeAsync(EmailLoginProof proof, CancellationToken cancellationToken);
}
