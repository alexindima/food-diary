using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Infrastructure;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Admin.PersistenceModel;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.ReadModel.Composition;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using NSubstitute;

namespace FoodDiary.Modules.Admin.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed partial class AdminUserPageIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime Now = new(2032, 2, 1, 12, 0, 0, DateTimeKind.Utc);
    private static readonly AdminDiaryFeedbackCriteria Criteria = new(Now, Now.AddDays(-30), Now.AddDays(-7), MinimumActiveDays: 2);

    [RequiresDockerFact]
    public async Task Feedback_AppliesContactRestrictionsOnlyToMcpAndBeforeLimitingResults() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        User newest = AddAccount(seed, "newest", Now.AddDays(-1));
        User firstTie = AddAccount(seed, "first", Now.AddDays(-2));
        User secondTie = AddAccount(seed, "second", Now.AddDays(-2));
        User requested = AddAccount(seed, "requested", Now);
        User qa = AddAccount(seed, "qa", Now);
        User running = AddAccount(seed, "running", Now.AddHours(1));
        User noTrial = AddAccount(seed, "never", trialEnd: null);
        User noDiary = AddAccount(seed, "empty", Now, hasDiary: false);
        var slot = AdminMcpQaAccount.Reserve(1, newest.Id, new DateTimeOffset(Now));
        slot.Apply(qa.Id, new DateTimeOffset(Now));
        seed.Set<AdminMcpQaAccount>().Add(slot);
        seed.Set<DiaryFeedbackReceipt>().Add(new DiaryFeedbackReceipt { UserId = requested.Id, QueuedAtUtc = Now });
        await seed.SaveChangesAsync();

        await using ServiceProvider provider = CreateProvider(seed);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserDiaryActivityReader diary = scope.ServiceProvider.GetRequiredService<IAdminUserDiaryActivityReader>();
        IAdminUserPageReader pages = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        IReadOnlyList<AdminDiaryFeedbackAccount> limited = await diary.GetFeedbackCandidatesAsync(Criteria, limit: 2, CancellationToken.None);
        IReadOnlyList<AdminDiaryFeedbackAccount> all = await diary.GetFeedbackCandidatesAsync(Criteria, limit: 10, CancellationToken.None);
        UserId[] expected = [newest.Id, .. new[] { firstTie.Id, secondTie.Id }.OrderBy(id => id.Value)];
        Assert.Equal(expected.Take(2), limited.Select(account => account.UserId));
        Assert.Equal(expected, all.Select(account => account.UserId));
        Assert.All(all, account => {
            Assert.True(account.IsContactable);
            Assert.True(account.ExpiredTrialWithoutSubscription);
            Assert.False(account.AlreadyRequested);
            Assert.Equal(2, account.DiaryActivity.ActiveDayCount);
        });

        AdminDiaryFeedbackAccount? sent = await diary.FindFeedbackAccountAsync(" REQUESTED@EXAMPLE.TEST ", Now, CancellationToken.None);
        Assert.NotNull(sent);
        Assert.True(sent.AlreadyRequested);
        Assert.True(sent.IsContactable);
        Assert.True(sent.ExpiredTrialWithoutSubscription);
        Assert.False((await diary.FindFeedbackAccountAsync(qa.Email!, Now, CancellationToken.None))!.IsContactable);
        Assert.False((await diary.FindFeedbackAccountAsync(running.Email!, Now, CancellationToken.None))!.ExpiredTrialWithoutSubscription);
        Assert.False((await diary.FindFeedbackAccountAsync(noTrial.Email!, Now, CancellationToken.None))!.ExpiredTrialWithoutSubscription);
        Assert.Equal(new AdminUserDiaryActivity(0, 0, LastMealAddedAtUtc: null),
            (await diary.FindFeedbackAccountAsync(noDiary.Email!, Now, CancellationToken.None))!.DiaryActivity);
        Assert.Null(await diary.FindFeedbackAccountAsync("request", Now, CancellationToken.None));

        var request = new AdminUserPageRequest(Search: null, Page: 1, Limit: 10, UserAccountStatusFilter.Active,
            new UserAdministrationFilter(Sort: UserAdministrationSort.EmailAscending), Now, Criteria, ExpiredTrialWithoutSubscriptionOnly: true);
        AdminUserPage combined = await pages.GetPageAsync(request, CancellationToken.None);
        Assert.Equal(5, combined.TotalItems);
        Assert.Equal([firstTie.Id.Value, newest.Id.Value, qa.Id.Value, requested.Id.Value, secondTie.Id.Value],
            combined.Items.Select(row => row.Id));
        AdminUserPage activityOnly = await pages.GetPageAsync(request with { ExpiredTrialWithoutSubscriptionOnly = false }, CancellationToken.None);
        Assert.Equal(7, activityOnly.TotalItems);
        Assert.Contains(activityOnly.Items, row => row.Id == running.Id.Value);
        Assert.Contains(activityOnly.Items, row => row.Id == noTrial.Id.Value);
        Assert.Empty(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task Page_KeepsCountRowsAndAccessTogetherWhenAccountIsDeletedAfterCount() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        User account = AddAccount(seed, "snapshot", Now);
        await seed.SaveChangesAsync();
        var delete = new BeforeSecondUserQuery(async token => {
            account.SetPremiumAccessEnd(Now);
            account.MarkDeleted(Now);
            await seed.SaveChangesAsync(token);
        });
        await using ServiceProvider provider = CreateProvider(seed, delete);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader pages = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        var request = new AdminUserPageRequest(account.Email, Page: 1, Limit: 1, UserAccountStatusFilter.Active,
            new UserAdministrationFilter(), Now, Criteria, ExpiredTrialWithoutSubscriptionOnly: true);

        AdminUserPage original = await pages.GetPageAsync(request, CancellationToken.None);

        Assert.True(delete.Applied);
        Assert.Equal(1, original.TotalItems);
        Assert.Equal(account.Id.Value, Assert.Single(original.Items).Id);
        Assert.Null(original.PremiumAccess[account.Id].RoleEndsAtUtc);
        AdminUserPage active = await pages.GetPageAsync(request, CancellationToken.None);
        Assert.Equal(0, active.TotalItems);
        Assert.Empty(active.Items);
        Assert.Empty(active.PremiumAccess);
        AdminUserPage deleted = await pages.GetPageAsync(request with {
            Status = UserAccountStatusFilter.Deleted,
            Feedback = null,
            ExpiredTrialWithoutSubscriptionOnly = false,
        }, CancellationToken.None);
        Assert.Equal(Now, Assert.Single(deleted.Items).DeletedAt);
        Assert.Equal(Now, deleted.PremiumAccess[account.Id].RoleEndsAtUtc);
        IAdminUserDiaryActivityReader diary = scope.ServiceProvider.GetRequiredService<IAdminUserDiaryActivityReader>();
        Assert.Null(await diary.FindFeedbackAccountAsync(account.Email!, Now, CancellationToken.None));
    }

    private static User AddAccount(FoodDiaryDbContext context, string name, DateTime? trialEnd, bool hasDiary = true) {
        var account = User.Create($"{name}@example.test", "hash");
        account.SetEmailConfirmed(isConfirmed: true);
        if (trialEnd is { } end) {
            account.StartPremiumTrial(end.AddDays(-7), TimeSpan.FromDays(7));
        }
        context.Users.Add(account);
        context.Entry(account).Property(user => user.CreatedOnUtc).CurrentValue = Now.AddDays(-15);
        if (hasDiary) {
            for (int day = 7; day <= 8; day++) {
                DateTime added = Now.AddDays(-day);
                var meal = Meal.Create(account.Id, added);
                context.Meals.Add(meal);
                context.Entry(meal).Property(item => item.CreatedOnUtc).CurrentValue = added;
            }
        }
        return account;
    }

    private static ServiceProvider CreateProvider(FoodDiaryDbContext seed, DbCommandInterceptor? interceptor = null) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) { ["ConnectionStrings:DefaultConnection"] = seed.Database.GetConnectionString() }).Build());
        if (interceptor is not null) {
            services.ConfigureDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(interceptor));
        }
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        services.AddReadModelComposition();
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
    }

    [ExcludeFromCodeCoverage]
    private sealed class BeforeSecondUserQuery(Func<CancellationToken, Task> change) : DbCommandInterceptor {
        private int _reads;
        public bool Applied { get; private set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("\"Users\"", StringComparison.Ordinal) && ++_reads == 2) {
                await change(cancellationToken);
                Applied = true;
            }
            return result;
        }
    }
}
