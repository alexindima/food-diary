using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Authentication.Infrastructure;
using FoodDiary.Authentication.Contracts.Options;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Infrastructure.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Services;
using FoodDiary.Authentication.Contracts.Authentication.Abstractions;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Identity.Infrastructure.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class IdentityAuthenticationRegistrationTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void AddIdentityAuthenticationInfrastructure_ComposesInEitherOrderAndKeepsSingletons(bool moduleFirst) {
        var services = new ServiceCollection();
        IConfiguration configuration = new ConfigurationBuilder().Build();
        if (moduleFirst) {
            Assert.Same(services, services.AddIdentityAuthenticationInfrastructure());
        }

        services.AddSharedAuthentication(configuration);
        if (!moduleFirst) {
            Assert.Same(services, services.AddIdentityAuthenticationInfrastructure());
        }

        services.AddSingleton(CreateOptions());
        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        using IServiceScope first = provider.CreateScope();
        using IServiceScope second = provider.CreateScope();
        IJwtTokenGenerator tokens = first.ServiceProvider.GetRequiredService<IJwtTokenGenerator>();
        IPasswordHasher hasher = first.ServiceProvider.GetRequiredService<IPasswordHasher>();
        IAdminSsoService sso = first.ServiceProvider.GetRequiredService<IAdminSsoService>();
        IAuthEmailSendLimiter limiter = first.ServiceProvider.GetRequiredService<IAuthEmailSendLimiter>();

        Assert.Multiple(
            () => Assert.IsType<InMemoryAuthEmailSendLimiter>(limiter),
            () => Assert.Same(limiter, second.ServiceProvider.GetRequiredService<IAuthEmailSendLimiter>()),
            () => Assert.IsType<JwtTokenGenerator>(tokens),
            () => Assert.IsType<PasswordHasher>(hasher),
            () => Assert.IsType<AdminSsoService>(sso),
            () => Assert.Same(sso, second.ServiceProvider.GetRequiredService<IAdminSsoService>()),
            () => Assert.Same(sso, provider.GetRequiredService<IAdminSsoService>()),
            () => Assert.Same(typeof(IdentityAuthenticationRegistration).Assembly, sso.GetType().Assembly),
            () => Assert.Same(tokens, second.ServiceProvider.GetRequiredService<IJwtTokenGenerator>()),
            () => Assert.Same(hasher, second.ServiceProvider.GetRequiredService<IPasswordHasher>()),
            () => Assert.Same(tokens, provider.GetRequiredService<IJwtTokenGenerator>()),
            () => Assert.Same(hasher, provider.GetRequiredService<IPasswordHasher>()),
            () => Assert.Same(typeof(IdentityAuthenticationRegistration).Assembly, tokens.GetType().Assembly),
            () => Assert.Same(typeof(IdentityAuthenticationRegistration).Assembly, hasher.GetType().Assembly));
    }

    [Fact]
    public void AddIdentityAuthenticationInfrastructure_ResolvesWithoutPersistenceAndPreservesContracts() {
        var storageServices = new ServiceCollection();
        storageServices.AddSharedAuthentication(new ConfigurationBuilder().Build());
        using ServiceProvider storage = storageServices.BuildServiceProvider();
        var services = new ServiceCollection();
        services.AddSingleton(storage.GetRequiredService<IAdminSsoCodeStore>());
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton(CreateOptions());
        services.AddIdentityAuthenticationInfrastructure();
        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
        IJwtTokenGenerator tokens = provider.GetRequiredService<IJwtTokenGenerator>();
        IPasswordHasher hasher = provider.GetRequiredService<IPasswordHasher>();
        var userId = UserId.New();
        var sessionId = RefreshTokenSessionId.New();
        string refresh = tokens.GenerateRefreshToken(userId, "test@example.com", ["Admin"], rememberMe: true, refreshSessionId: sessionId);
        (UserId userId, string? email, bool rememberMe, RefreshTokenSessionId? refreshSessionId)? validated = tokens.ValidateToken(refresh);

        Assert.NotNull(validated);
        Assert.Multiple(
            () => Assert.Equal(userId, validated.Value.userId),
            () => Assert.Equal("test@example.com", validated.Value.email),
            () => Assert.True(validated.Value.rememberMe),
            () => Assert.Equal(sessionId, validated.Value.refreshSessionId),
            () => Assert.Null(tokens.ValidateToken(tokens.GenerateAccessToken(userId, "test@example.com", ["User"]))),
            () => Assert.True(hasher.Verify("test-password", hasher.Hash("test-password"))));
    }

    [Fact]
    public void AddInfrastructure_DoesNotOwnIdentityAuthenticationImplementations() {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().Build()).AddOutboxProcessing(new ConfigurationBuilder().Build()).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();

        Assert.Multiple(
            () => Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IJwtTokenGenerator)),
            () => Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IAdminSsoService)),
            () => Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IPasswordHasher)));
    }

    private static IOptions<JwtOptions> CreateOptions() => MsOptions.Create(new JwtOptions {
        SecretKey = "identity-adapter-test-key-only-123456789",
        Issuer = "FoodDiaryTests",
        Audience = "FoodDiaryTestClients",
        ExpirationMinutes = 60,
        RefreshTokenExpirationDays = 7,
        RememberMeRefreshTokenExpirationDays = 90,
    });
}
