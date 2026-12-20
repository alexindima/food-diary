using FoodDiary.Modules.Identity.PersistenceModel;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Identity.Infrastructure.Persistence;

public sealed class IdentityDbContext(DbContextOptions<IdentityDbContext> options) : DbContext(options) {
    public DbSet<UserLoginEvent> UserLoginEvents => Set<UserLoginEvent>();
    public DbSet<UserRefreshTokenSession> UserRefreshTokenSessions => Set<UserRefreshTokenSession>();
    public DbSet<UserPasskey> UserPasskeys => Set<UserPasskey>();
    public DbSet<PasskeyChallenge> PasskeyChallenges => Set<PasskeyChallenge>();
    public DbSet<EmailLoginChallenge> EmailLoginChallenges => Set<EmailLoginChallenge>();
    public DbSet<ConsumedTelegramAssertion> ConsumedTelegramAssertions => Set<ConsumedTelegramAssertion>();
    public DbSet<TelegramAssertionPolicy> TelegramAssertionPolicies => Set<TelegramAssertionPolicy>();
    public DbSet<TelegramLoginTicket> TelegramLoginTickets => Set<TelegramLoginTicket>();
    public DbSet<TelegramOperation> TelegramOperations => Set<TelegramOperation>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.ApplyIdentityPersistenceModel();
}
