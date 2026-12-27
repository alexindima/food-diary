using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserRepositoryDefaultMethodTests {
    [Fact]
    public async Task UserRepository_UpdateAsync_WithAuditEvents_DelegatesToLegacyUpdateOverload() {
        var stub = new RecordingUserRepository();
        IUserRepository repository = stub;
        var user = User.Create("user@test.com", "hashed");
        using var cancellationTokenSource = new CancellationTokenSource();

        await repository.UpdateAsync(user, [], cancellationTokenSource.Token);

        Assert.Same(user, stub.CapturedUpdatedUser);
        Assert.Equal(cancellationTokenSource.Token, stub.CapturedUpdateCancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingUserRepository : IUserRepository {
        public User? CapturedUpdatedUser { get; private set; }
        public CancellationToken CapturedUpdateCancellationToken { get; private set; }

        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<User> AddAsync(User user, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task UpdateAsync(User user, CancellationToken cancellationToken = default) {
            CapturedUpdatedUser = user;
            CapturedUpdateCancellationToken = cancellationToken;
            return Task.CompletedTask;
        }
    }
}
