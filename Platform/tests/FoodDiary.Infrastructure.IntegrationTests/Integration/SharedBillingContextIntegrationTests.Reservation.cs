using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RenewalReservation_SerializesDeletionAndReleasesOwnerBeforeProviderAsync(bool deletionFirst) {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        User user = await AddBillingOwnerAsync(owner);
        DateTime at = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        owner.BillingSubscriptions.Add(CreateDueSubscription(user, at));
        await owner.SaveChangesAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = timeout.Token;
        string connection = owner.Database.GetConnectionString()!;
        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(connection);
        await using FoodDiaryDbContext observer = databaseFixture.CreateDbContext(connection);
        await owner.Database.OpenConnectionAsync(token);
        await worker.Database.OpenConnectionAsync(token);
        int ownerPid = ((NpgsqlConnection)owner.Database.GetDbConnection()).ProcessID;
        int workerPid = ((NpgsqlConnection)worker.Database.GetDbConnection()).ProcessID;
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(at));
        Task? deletion = null;
        await using ServiceProvider services = CreateProvider(worker, includeUsers: true, clock, collection =>
            collection.AddScoped(provider => {
                UserProfileProjectionService profiles = provider.GetRequiredService<UserProfileProjectionService>();
                IUserBillingProfileReadModelRepository paused = Substitute.For<IUserBillingProfileReadModelRepository>();
                paused.GetBillingProfileIncludingDeletedAsync(user.Id, Arg.Any<CancellationToken>()).Returns(async call => {
                    UserBillingProfileModel? profile = await profiles.GetBillingProfileIncludingDeletedAsync(user.Id, call.Arg<CancellationToken>());
                    if (!deletionFirst && deletion is null) {
                        // The profile was just read, but PrepareRenewalAsync has not run yet.
                        Assert.Null((await observer.BillingSubscriptions.AsNoTracking().SingleAsync(token)).RenewalAttemptKey);
                        user.DeleteAccount(at);
                        deletion = owner.SaveChangesAsync(token);
                        await WaitForContentionAsync(ownerPid, workerPid, deletion);
                    }
                    return profile;
                });
                return paused;
            }));
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(async _ => {
                // A deletion waiting for the reservation can commit during provider HTTP.
                Assert.False(deletionFirst, "The provider received a new charge after the deletion won.");
                Assert.NotNull(deletion);
                await deletion.WaitAsync(token);
                Assert.NotNull((await observer.BillingSubscriptions.AsNoTracking().SingleAsync(token)).RenewalAttemptKey);
                return Result.Success(new BillingRecurringPaymentModel("R", "method", "price", "monthly", "active",
                    at, at.AddMonths(1), "yookassa-renewal:R:succeeded", 299m, "RUB", ProviderMetadataJson: null, OccurredAtUtc: at));
            });
        IBillingSubscriptionWriteRepository subscriptions = services.GetRequiredService<IBillingSubscriptionWriteRepository>();
        ISender users = CreateBillingProfiles(services);
        var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, services.GetRequiredService<IBillingPaymentWriteRepository>(),
            users, services.GetRequiredService<IBillingTransactionRunner>(), [gateway], new BillingAccessService(users, subscriptions, clock), clock);
        var command = new RenewDueSubscriptionsCommand(gateway.Provider, 10);
        if (deletionFirst) {
            await using IDbContextTransaction transaction = await owner.Database.BeginTransactionAsync(token);
            user.DeleteAccount(at);
            await owner.SaveChangesAsync(token);
            Task renewal = handler.Handle(command, token);
            try {
                await WaitForContentionAsync(workerPid, ownerPid, renewal);
            } finally {
                await transaction.CommitAsync(token);
                await renewal;
            }
        } else {
            await handler.Handle(command, token);
        }

        await gateway.Received(deletionFirst ? 0 : 1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        BillingSubscription current = await observer.BillingSubscriptions.AsNoTracking().SingleAsync(token);
        Assert.Equal("canceled", current.Status);
        Assert.Null(current.NextBillingAttemptUtc);
        Assert.Null(current.RenewalAttemptKey);
        Assert.Equal(!deletionFirst, await observer.BillingPayments.AnyAsync(token));

        async Task WaitForContentionAsync(int blocked, int blocker, Task pending) {
            while (!await observer.Database.SqlQuery<bool>(
                       $"SELECT {blocker} = ANY(pg_blocking_pids({blocked})) AS \"Value\"").SingleAsync(token)) {
                Assert.False(pending.IsCompleted, "The competing transaction did not wait for the owner row.");
                await Task.Delay(10, token);
            }
        }
    }
}
