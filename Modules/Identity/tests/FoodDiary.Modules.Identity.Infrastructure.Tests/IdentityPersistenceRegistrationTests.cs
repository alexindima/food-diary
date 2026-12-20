using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Users;
using FoodDiary.Modules.Identity.PersistenceModel;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Contracts.Authentication.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Persistence.Abstractions;
using NSubstitute;

namespace FoodDiary.Modules.Identity.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class IdentityPersistenceRegistrationTests {
    [Fact]
    public void AddIdentityPersistence_ReadModelRepositorySharesScopedSessionRepository() {
        var services = new ServiceCollection();
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<IUserLoginEventQuery, UnusedLoginEventQuery>();
        services.AddScoped(_ => Substitute.For<IModuleTransactionCoordinator>());
        services.AddScoped<IModuleContextFactory>(provider => provider.GetRequiredService<FoodDiaryDbContext>());
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString("N")));
        services.AddIdentityPersistence();
        using ServiceProvider provider = services.BuildServiceProvider();
        using IServiceScope scope = provider.CreateScope();
        Assert.Same(scope.ServiceProvider.GetRequiredService<IRefreshTokenSessionRepository>(),
            scope.ServiceProvider.GetRequiredService<IRefreshTokenSessionReadModelRepository>());
    }

    [Fact]
    public void AddIdentityPersistence_LoginEventAndPasskeyAliasesShareOneInstancePerScope() {
        var services = new ServiceCollection();
        services.AddSingleton<IUserLoginEventQuery, UnusedLoginEventQuery>();
        services.AddSingleton(TimeProvider.System);
        services.AddMemoryCache();
        services.AddScoped(_ => Substitute.For<IModuleTransactionCoordinator>());
        services.AddScoped<IModuleContextFactory>(provider => provider.GetRequiredService<FoodDiaryDbContext>());
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString("N")));
        services.AddScoped(_ => Substitute.For<IUserAuthenticationIdentityService>());
        Assert.Same(services, services.AddIdentityPersistence());
        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions {
            ValidateScopes = true,
            ValidateOnBuild = true,
        });
        using IServiceScope first = provider.CreateScope();
        using IServiceScope second = provider.CreateScope();
        IUserLoginEventRepository repository = first.ServiceProvider.GetRequiredService<IUserLoginEventRepository>();
        IPasskeyStore passkeys = first.ServiceProvider.GetRequiredService<IPasskeyStore>();

        Assert.Multiple(
            () => Assert.Same(passkeys, first.ServiceProvider.GetRequiredService<IPasskeyReadStore>()),
            () => Assert.NotSame(passkeys, second.ServiceProvider.GetRequiredService<IPasskeyStore>()),
            () => Assert.IsType<UserLoginEventRepository>(repository),
            () => Assert.Same(repository, first.ServiceProvider.GetRequiredService<IUserLoginEventReadRepository>()),
            () => Assert.Same(repository, first.ServiceProvider.GetRequiredService<IUserLoginEventWriteRepository>()),
            () => Assert.NotSame(repository, second.ServiceProvider.GetRequiredService<IUserLoginEventRepository>()),
            () => Assert.Same(typeof(IdentityModuleRegistration).Assembly, repository.GetType().Assembly));
    }

    [Fact]
    public void AddIdentityPersistence_TelegramReplayGuardIsScopedAndUsesModuleOwnedModel() {
        var services = new ServiceCollection();
        services.AddSingleton<IUserLoginEventQuery, UnusedLoginEventQuery>();
        services.AddMemoryCache();
        services.AddSingleton(TimeProvider.System);
        services.AddScoped(_ => Substitute.For<IModuleTransactionCoordinator>());
        services.AddScoped<IModuleContextFactory>(provider => provider.GetRequiredService<FoodDiaryDbContext>());
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString("N")));
        services.AddScoped(_ => Substitute.For<IUserAuthenticationIdentityService>());
        Assert.Same(services, services.AddIdentityPersistence());
        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
        using IServiceScope first = provider.CreateScope();
        using IServiceScope second = provider.CreateScope();
        ITelegramAssertionReplayGuard guard = first.ServiceProvider.GetRequiredService<ITelegramAssertionReplayGuard>();

        Assert.Multiple(
            () => Assert.IsType<TelegramAssertionReplayGuard>(guard),
            () => Assert.Same(guard, first.ServiceProvider.GetRequiredService<ITelegramAssertionReplayGuard>()),
            () => Assert.NotSame(guard, second.ServiceProvider.GetRequiredService<ITelegramAssertionReplayGuard>()),
            () => Assert.Same(typeof(IdentityModuleRegistration).Assembly, guard.GetType().Assembly),
            () => Assert.Same(typeof(IdentityPersistenceModelRegistration).Assembly, typeof(ConsumedTelegramAssertion).Assembly));
    }

    [Fact]
    public async Task RegisteredLoginCodeEligibility_RequiresLiveChallengeForThisRecipient() {
        var services = new ServiceCollection();
        IUserAuthenticationIdentityService users = Substitute.For<IUserAuthenticationIdentityService>();
        services.AddScoped(_ => users);
        services.AddScoped<IModuleContextFactory>(provider => provider.GetRequiredService<FoodDiaryDbContext>());
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString("N")));
        services.AddIdentityPersistence();
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IdentityDbContext context = scope.ServiceProvider.GetRequiredService<IdentityDbContext>();
        IEmailLoginCodeEligibility eligibility = scope.ServiceProvider.GetRequiredService<IEmailLoginCodeEligibility>();
        DateTime now = new(2026, 1, 1, 12, 0, 0, DateTimeKind.Utc);
        const string recipient = "login@example.test";
        var target = new UserEmailLoginTargetModel(recipient, "en", UserId.New(), 1);
        users.GetEmailLoginTargetAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns(target);
        var current = new EmailLoginChallenge {
            EmailHash = SecurityTokenGenerator.NormalizeForSecureHashing(recipient),
            ProtectedProof = "test",
            ChallengeId = Guid.NewGuid(),
            ExpiresAtUtc = now.AddMinutes(10),
            AttemptsLeft = 1,
        };
        context.EmailLoginChallenges.Add(current);
        await context.SaveChangesAsync();

        Guid deliveryId = EmailLoginProof.DeliveryId(current.ChallengeId, target);
        Assert.True(await eligibility.CanDeliverAsync(deliveryId, " Login@example.test ", now, CancellationToken.None));
        Assert.False(await eligibility.CanDeliverAsync(deliveryId, "other@example.test", now, CancellationToken.None));
        Assert.False(await eligibility.CanDeliverAsync(Guid.NewGuid(), recipient, now, CancellationToken.None));
        Assert.False(await eligibility.CanDeliverAsync(deliveryId, recipient, current.ExpiresAtUtc, CancellationToken.None));
        UserEmailLoginTargetModel?[] invalidated = [
            target with { SecurityVersion = 2 }, target with { UserId = UserId.New() },
            target with { UserId = null, SecurityVersion = 0 }, null,
        ];
        foreach (UserEmailLoginTargetModel? changed in invalidated) {
            users.GetEmailLoginTargetAsync(recipient, Arg.Any<CancellationToken>()).Returns(changed);
            Assert.False(await eligibility.CanDeliverAsync(deliveryId, recipient, now, CancellationToken.None));
        }
        users.GetEmailLoginTargetAsync(recipient, Arg.Any<CancellationToken>()).Returns(target);
        Assert.True(await eligibility.CanDeliverAsync(deliveryId, recipient, now, CancellationToken.None));

        context.Entry(current).Property(entry => entry.AttemptsLeft).CurrentValue = 0;
        await context.SaveChangesAsync();
        Assert.False(await eligibility.CanDeliverAsync(deliveryId, recipient, now, CancellationToken.None));
    }

    [ExcludeFromCodeCoverage]
    private sealed class UnusedLoginEventQuery : IUserLoginEventQuery {
        public Task<(IReadOnlyList<UserLoginEventReadModel> Items, int TotalItems)> GetPagedAsync(
            int page, int limit, Guid? userId, string? search, CancellationToken cancellationToken = default,
            DateTimeOffset? fromUtc = null, DateTimeOffset? toUtc = null, string? provider = null, string? device = null,
            UserLoginEventSort sort = UserLoginEventSort.LoggedInDescending) =>
            throw new NotSupportedException("Registration fixture does not execute composed SQL reads.");

        public Task<IReadOnlyList<UserLoginDeviceSummaryModel>> GetDeviceSummaryAsync(
            DateTime? fromUtc, DateTime? toUtc, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException("Registration fixture does not execute composed SQL reads.");
    }
}
