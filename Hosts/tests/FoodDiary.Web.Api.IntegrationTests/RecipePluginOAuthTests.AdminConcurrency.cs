using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserManualPremiumGrant;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    public async Task ConcurrentPremiumDraftsForTheSameAccountOnlyApplyOneChange() {
        using HttpClient targetBrowser = CreateBrowser(WebOrigin, cookies: true);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, targetBrowser);
        Guid actorId = factory.AdminOperator.Id.Value;
        DateTimeOffset firstEnd = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).AddDays(30);
        DateTimeOffset secondEnd = firstEnd.AddDays(15);
        Guid firstId = await PrepareAsync(firstEnd);
        Guid secondId = await PrepareAsync(secondEnd);

        AdminMcpOperationModel?[] receipts = await Task.WhenAll(ConfirmAsync(firstId), ConfirmAsync(secondId));
        Assert.Single(receipts.OfType<AdminMcpOperationModel>(), receipt => receipt.Status == AdminMcpOperationStatus.Applied);

        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
        Result<AdminMcpOperationModel> first = await sender.Send(new GetAdminMcpOperationQuery(actorId, firstId));
        Result<AdminMcpOperationModel> second = await sender.Send(new GetAdminMcpOperationQuery(actorId, secondId));
        Assert.True(first.IsSuccess);
        Assert.True(second.IsSuccess);
        AdminMcpOperationModel[] operations = [first.Value, second.Value];
        AdminMcpOperationModel applied = Assert.Single(operations, operation => operation.Status == AdminMcpOperationStatus.Applied);
        Assert.Single(operations, operation => operation.Status == AdminMcpOperationStatus.Stale);

        UserManualPremiumGrantModel? grant = await sender.Send(new GetUserManualPremiumGrantQuery(new UserId(target.Id)));
        Assert.NotNull(grant);
        Assert.Equal(applied.PremiumEndsAtUtc?.UtcDateTime, grant.EndsAtUtc);

        async Task<Guid> PrepareAsync(DateTimeOffset end) {
            await using AsyncServiceScope prepareScope = factory.Services.CreateAsyncScope();
            ISender prepareSender = prepareScope.ServiceProvider.GetRequiredService<ISender>();
            Result<AdminMcpOperationModel> result = await prepareSender.Send(new PrepareAdminMcpOperationCommand(
                actorId, target.Id, AdminMcpOperationKind.ExtendManualPremium, "Test simultaneous approvals", end));
            Assert.True(result.IsSuccess);
            Assert.Equal(AdminMcpOperationStatus.Pending, result.Value.Status);
            return result.Value.OperationId;
        }

        async Task<AdminMcpOperationModel?> ConfirmAsync(Guid operationId) {
            await using AsyncServiceScope confirmScope = factory.Services.CreateAsyncScope();
            ISender confirmSender = confirmScope.ServiceProvider.GetRequiredService<ISender>();
            try {
                Result<AdminMcpOperationModel> result = await confirmSender.Send(new ConfirmAdminMcpOperationCommand(actorId, operationId));
                Assert.True(result.IsSuccess);
                return result.Value;
            } catch (DbUpdateConcurrencyException) {
                // The HTTP boundary uses the host's existing 409 mapping for a race between stale EF writes.
                return null;
            }
        }
    }
}
