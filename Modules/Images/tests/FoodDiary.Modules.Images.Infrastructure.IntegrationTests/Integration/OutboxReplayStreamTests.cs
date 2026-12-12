using FoodDiary.Persistence.Abstractions;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Outbox.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Infrastructure.Persistence;
using FoodDiary.Outbox.Management.Contracts.Common.Abstractions.Outbox;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.PersistenceModel.Images;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Images.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class OutboxReplayStreamTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Adapter_PreservesProjectionTrackingFiltersAndBoundedList() {
        DateTime now = new(2026, 9, 3, 10, 0, 0, DateTimeKind.Utc);
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var services = new ServiceCollection();
        services.AddSingleton(context);
        services.AddSingleton<IModuleContextFactory>(context);
        services.AddImagesInfrastructure();
        services.AddImagesInfrastructure();
        await using ServiceProvider provider = services.BuildServiceProvider();
        IOutboxReplayStream stream = Assert.Single(provider.GetServices<IOutboxReplayStream>());
        ImagesDbContext owned = provider.GetRequiredService<ImagesDbContext>();
        Assert.Equal(ServiceLifetime.Scoped, Assert.Single(services, descriptor => descriptor.ServiceType == typeof(IOutboxReplayStream)).Lifetime);
        Assert.Equal("image_object_deletion", stream.Name);
        Assert.Equal(1, stream.Order);
        Assert.Null(stream.ReplayRejectionReason);
        var message = ImageObjectDeletionOutboxMessage.Create("users/test/replay.webp", now.AddMinutes(-3));
        message.MarkDeadLettered("failure", now);
        context.Add(message);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        owned.ChangeTracker.Clear();

        OutboxDeadLetterMessageModel listed = Assert.Single(await stream.ListAsync(1));
        Assert.Empty(owned.ChangeTracker.Entries());
        Assert.Multiple(
            () => Assert.Equal(message.Id, listed.MessageId),
            () => Assert.Equal(message.ObjectKey, listed.Summary),
            () => Assert.Equal("failure", listed.LastError),
            () => Assert.Equal(1, listed.AttemptCount));
        Assert.Null(await stream.FindAsync(Guid.NewGuid(), forUpdate: false));
        Assert.Empty(owned.ChangeTracker.Entries());
        OutboxReplayEntry? found = await stream.FindAsync(message.Id, forUpdate: false);
        Assert.NotNull(found);
        Assert.Same(owned.ChangeTracker.Entries<ImageObjectDeletionOutboxMessage>().Single().Entity, found.Message);
        Assert.Equal(EntityState.Unchanged, owned.Entry(found.Message).State);
        Assert.Equal(listed.Summary, found.Summary);
        Assert.Equal(listed.LastError, found.LastError);

        var active = ImageObjectDeletionOutboxMessage.Create("users/test/replay.webp", now.AddMinutes(-3));
        var processed = ImageObjectDeletionOutboxMessage.Create("users/test/replay.webp", now.AddMinutes(-3));
        processed.MarkDeadLettered("processed", now.AddMinutes(1));
        processed.MarkProcessed(now.AddMinutes(2));
        var newer = ImageObjectDeletionOutboxMessage.Create("users/test/newer.webp", now.AddMinutes(-4));
        newer.MarkDeadLettered("second failure", now.AddSeconds(30));
        context.AddRange(active, processed, newer);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        owned.ChangeTracker.Clear();
        Assert.Equal(newer.Id, Assert.Single(await stream.ListAsync(1)).MessageId);
        Assert.Equal(new[] { newer.Id, message.Id }, (await stream.ListAsync(2)).Select(item => item.MessageId));
        Assert.Equal(new[] { newer.Id, message.Id }, (await stream.ListAsync(10)).Select(item => item.MessageId));
        Assert.Empty(owned.ChangeTracker.Entries());
        OutboxReplayEntry? activeEntry = await stream.FindAsync(active.Id, forUpdate: false);
        Assert.NotNull(activeEntry);
        Assert.Equal(active.Id, activeEntry.Message.Id);
        Assert.Equal(EntityState.Unchanged, owned.Entry(activeEntry.Message).State);
        context.ChangeTracker.Clear();
        owned.ChangeTracker.Clear();
        Assert.Null(await stream.FindAsync(Guid.NewGuid(), forUpdate: false));
        Assert.Empty(owned.ChangeTracker.Entries());
    }
}
