using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    [RequiresDockerFact]
    public async Task ClientTaskUpgrade_BindsOnlyUnambiguousRelationshipsAndKeepsTheForeignKeyAsync() {
        const string previous = "20261216234810_ProtectActiveRecipePublicationImages";
        const string migration = "20261218135536_BindClientTasksToInvitation";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var specialist = User.Create("specialist@example.test", "hash");
        var client = User.Create("client@example.test", "hash");
        DateTime now = DateTime.UtcNow;
        var former = DietologistInvitation.Create(client.Id, specialist.Email!, "former", now.AddDays(1), DietologistPermissions.AllEnabled);
        former.Accept(specialist.Id);
        former.Revoke();
        var current = DietologistInvitation.Create(client.Id, specialist.Email!, "current", now.AddDays(1), DietologistPermissions.AllEnabled);
        current.Accept(specialist.Id);
        await InitialBaselineUserFixture.InsertAccountsAsync(context, client, specialist);
        context.AddRange(former, current);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await context.DietologistInvitations.Where(i => i.Id == former.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.AcceptedAtUtc, now.AddDays(-5)).SetProperty(i => i.RevokedAtUtc, now.AddDays(-2)));
        await context.DietologistInvitations.Where(i => i.Id == current.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.AcceptedAtUtc, now.AddDays(-3)));
        foreach ((string label, double days) in new[] { ("unknown", -6d), ("former", -4d), ("overlap", -2.5), ("current", -1d) }) {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "ClientTasks" ("Id", "ClientUserId", "DietologistUserId", "Title", "CreatedOnUtc", "Status")
                VALUES ({Guid.NewGuid()}, {client.Id.Value}, {specialist.Id.Value}, {label}, {now.AddDays(days)}, 'Open')
                """);
        }

        await migrator.MigrateAsync(migration);
        Dictionary<string, DietologistInvitationId?> bindings = await context.ClientTasks.AsNoTracking()
            .Select(task => new { task.Title, task.InvitationId })
            .ToDictionaryAsync(task => task.Title, task => task.InvitationId, StringComparer.Ordinal);
        Assert.Null(bindings["unknown"]);
        Assert.Null(bindings["overlap"]);
        Assert.Equal(former.Id, bindings["former"]);
        Assert.Equal(current.Id, bindings["current"]);
        PostgresException violation = await Assert.ThrowsAsync<PostgresException>(() =>
            context.DietologistInvitations.Where(i => i.Id == former.Id).ExecuteDeleteAsync());
        Assert.Equal("FK_ClientTasks_DietologistInvitations_InvitationId", violation.ConstraintName);

        await migrator.MigrateAsync(previous);
        await migrator.MigrateAsync(migration);
        Assert.Equal(4, await context.ClientTasks.CountAsync());
        Assert.Equal(2, await context.ClientTasks.CountAsync(task => task.InvitationId == null));
    }
}
