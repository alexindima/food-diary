using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class BillingAccountReservationTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount.ReserveBillingAccountCommand")]
    public async Task ReserveBillingAccount_RequiresCallerTransactionAndBlocksConcurrentDeletionUntilCommitAsync() {
        await using AsyncServiceScope accountScope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext accounts = accountScope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var owner = User.Create($"reservation-{Guid.NewGuid():N}@example.com", "hash");
        accounts.Users.Add(owner);
        await accounts.SaveChangesAsync();

        await using AsyncServiceScope billingScope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext billing = billingScope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        ISender sender = billingScope.ServiceProvider.GetRequiredService<ISender>();
        IAtomicCommandExecutor transaction = billingScope.ServiceProvider.GetRequiredService<IAtomicCommandExecutor>();
        var reservation = new ReserveBillingAccountCommand(owner.Id);
        await Assert.ThrowsAsync<InvalidOperationException>(() => sender.Send(reservation, CancellationToken.None));

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        Task? deletion = null;
        bool blocked = await transaction.ExecuteAsync(async token => {
            UserBillingProfileModel? profile = await sender.Send(reservation, token);
            Assert.NotNull(profile);
            Assert.Equal(owner.Id, profile.UserId);
            Assert.True(profile.IsActive);
            Assert.False(profile.IsDeleted);
            // The nested command returned. Its row lock must still belong to the caller.
            owner.DeleteAccount(DateTime.UtcNow);
            deletion = accounts.SaveChangesAsync(timeout.Token);
            return await TransactionWait.ObserveAsync(billing, deletion, token);
        }, timeout.Token);
        Assert.NotNull(deletion);
        await deletion.WaitAsync(timeout.Token);
        Assert.True(blocked, "The account was deleted before the reservation committed.");
        UserBillingProfileModel? closed = await transaction.ExecuteAsync(token => sender.Send(reservation, token), timeout.Token);
        Assert.NotNull(closed);
        Assert.True(closed.IsDeleted);
        Assert.False(closed.IsActive);
    }
}
