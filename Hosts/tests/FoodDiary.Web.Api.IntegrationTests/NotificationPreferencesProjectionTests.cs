using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationPreferences;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class NotificationPreferencesProjectionTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task GetPreferences_ProjectsPersistedFlagsAndDelaysWithoutLoadingTheUserGraph() {
        var capture = new PreferenceReadCapture();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(capture))));
        var user = User.Create($"preferences-{Guid.NewGuid():N}@example.com", "test");
        user.UpdatePreferences(new UserPreferenceUpdate(new FastingReminderDelayUpdate(3, 7),
            PushNotificationsEnabled: true, FastingPushNotificationsEnabled: false, SocialPushNotificationsEnabled: true,
            PersonalReminders: new PersonalReminderUpdate(MealReminderEnabled: true, MealReminderMinuteOfDay: 0,
                WeightReminderEnabled: true, WeightReminderMinuteOfDay: 525, WeightReminderIsoDayOfWeek: 3)));
        await using (AsyncServiceScope writer = host.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            db.Add(user);
            await db.SaveChangesAsync();
        }

        await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
        Assert.IsNotAssignableFrom<IUserNotificationProfileService>(
            reader.ServiceProvider.GetRequiredService<IUserNotificationProfileReadService>());
        capture.Reads.Value = [];
        Result<NotificationPreferencesModel> result = await reader.ServiceProvider.GetRequiredService<ISender>()
            .Send(new GetNotificationPreferencesQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new NotificationPreferencesModel(
            PushNotificationsEnabled: true, FastingPushNotificationsEnabled: false, SocialPushNotificationsEnabled: true,
            FastingCheckInReminderHours: 3, FastingCheckInFollowUpReminderHours: 7,
            MealReminderEnabled: true, MealReminderMinuteOfDay: 0,
            WeightReminderEnabled: true, WeightReminderMinuteOfDay: 525, WeightReminderIsoDayOfWeek: 3), result.Value);
        // One access check and one projection, or a single combined query.
        List<(string Sql, DbContext Context)> reads = capture.Reads.Value;
        Assert.InRange(reads.Count, 1, 2);
        Assert.Single(reads, read => read.Sql.Contains("\"UserPreferences\"", StringComparison.Ordinal));
        foreach ((string sql, DbContext context) in reads) {
            Assert.Empty(context.ChangeTracker.Entries());
            foreach (string table in new[] { "WeightGoals", "WaistGoals", "UserRoles", "UserActivity", "UserNutritionProfiles" }) {
                Assert.DoesNotContain(table, sql, StringComparison.Ordinal);
            }
            Assert.DoesNotContain("\"Password\"", sql, StringComparison.Ordinal);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class PreferenceReadCapture : DbCommandInterceptor {
        // Exclude startup work and background polling in the same test host.
        public AsyncLocal<List<(string Sql, DbContext Context)>?> Reads { get; } = new();

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (eventData.Context is { } context) {
                Reads.Value?.Add((command.CommandText, context));
            }
            return ValueTask.FromResult(result);
        }
    }
}
