using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Commands.UpdateAdminUser;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Testing.Assertions;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class CommittedAuditTests(PostgresApiWebApplicationFactory factory) : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData("rollback", 1, 0)]
    [InlineData("retry", 2, 1)]
    [InlineData("success", 1, 1)]
    public async Task UserUpdate_OnlyCommittedAttemptEmitsAuditAsync(string outcome, int attempts, int events) {
        using var audit = new AuditObserver();
        var gate = new UpdateInterceptor(outcome, audit);
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
            services.AddLogging(logging => logging.AddProvider(audit).AddFilter<AuditObserver>(category: null, LogLevel.Information));
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(gate));
        }));
        await using AsyncServiceScope seed = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = seed.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"audit-{Guid.NewGuid():N}@example.com", "test");
        db.Add(user);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        ISender sender = writer.ServiceProvider.GetRequiredService<ISender>();
        var change = new UpdateAdminUserCommand(user.Id.Value, IsActive: null, IsEmailConfirmed: true, Roles: null,
            Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null, ActorUserId: Guid.NewGuid());
        if (outcome is "rollback") {
            Exception? failure = await Record.ExceptionAsync(() => sender.Send(change, CancellationToken.None));
            Assert.NotNull(failure);
            Assert.Equal("Simulated write rejection", failure.GetBaseException().Message);
        } else {
            ResultAssert.Success(await sender.Send(change, CancellationToken.None));
        }

        bool saved = await db.Users.AsNoTracking().Where(x => x.Id == user.Id).Select(x => x.IsEmailConfirmed).SingleAsync();
        Assert.Multiple(
            () => Assert.Equal(attempts, gate.Attempts),
            () => Assert.Equal(outcome is not "rollback", saved),
            () => Assert.False(gate.AuditBeforeSave),
            () => Assert.Equal(events, audit.Updates));
    }

    [ExcludeFromCodeCoverage]
    private sealed class UpdateInterceptor(string outcome, AuditObserver audit) : DbCommandInterceptor {
        public int Attempts { get; private set; }
        public bool AuditBeforeSave { get; private set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("UPDATE \"Users\"", StringComparison.Ordinal)) {
                AuditBeforeSave |= audit.Updates > 0;
                Attempts++;
                if (outcome is "rollback") {
                    throw new InvalidOperationException("Simulated write rejection");
                }
                if (outcome is "retry" && Attempts == 1) {
                    throw new TimeoutException("Simulated transient write failure");
                }
            }
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class AuditObserver : ILoggerProvider, ILogger {
        public int Updates { get; private set; }
        public ILogger CreateLogger(string categoryName) => this;
        public bool IsEnabled(LogLevel logLevel) => logLevel == LogLevel.Information;
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public void Dispose() { }

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) {
            if (state is IEnumerable<KeyValuePair<string, object?>> fields && fields.Any(field =>
                    field.Key is "Action" && field.Value is "admin.user.update")) {
                Updates++;
            }
        }
    }
}
