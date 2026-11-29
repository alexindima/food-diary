using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Results;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    public async Task DraftCleanupDeletesOnlyExpiredUnappliedOperationsInBoundedBatches() {
        using HttpClient appliedBrowser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient pendingBrowser = CreateBrowser(WebOrigin, cookies: true);
        CookieIdentity appliedTarget = await CookieAuthenticationScenario.RegisterAsync(factory, appliedBrowser);
        CookieIdentity pendingTarget = await CookieAuthenticationScenario.RegisterAsync(factory, pendingBrowser);
        Guid actor = factory.AdminOperator.Id.Value;
        DateTimeOffset cutoff = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).AddMinutes(2);

        Guid applied = await PrepareDraftAsync(appliedTarget.Id, cutoff);
        Guid older = await PrepareDraftAsync(pendingTarget.Id, cutoff.AddSeconds(-5));
        Guid atCutoff = await PrepareDraftAsync(pendingTarget.Id, cutoff);
        Guid recent = await PrepareDraftAsync(pendingTarget.Id, cutoff.AddHours(1));

        await using (AsyncServiceScope scope = factory.Services.CreateAsyncScope()) {
            ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
            Result<AdminMcpOperationModel> receipt = await sender.Send(new ConfirmAdminMcpOperationCommand(actor, applied));
            Assert.True(receipt.IsSuccess);
            Assert.Equal(AdminMcpOperationStatus.Applied, receipt.Value.Status);
        }

        await using (AsyncServiceScope scope = factory.Services.CreateAsyncScope()) {
            ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
            var batch = new CleanupAdminMcpDraftsCommand(cutoff, BatchSize: 1, MaxBatches: 1);
            Assert.Equal(1, await sender.Send(batch));
            Assert.True((await sender.Send(new GetAdminMcpOperationQuery(actor, older))).IsFailure);
            Assert.True((await sender.Send(new GetAdminMcpOperationQuery(actor, atCutoff))).IsSuccess);
            Assert.Equal(1, await sender.Send(batch));
            Assert.Equal(0, await sender.Send(batch));
            Assert.True((await sender.Send(new GetAdminMcpOperationQuery(actor, atCutoff))).IsFailure);
            Assert.Equal(AdminMcpOperationStatus.Applied, (await sender.Send(new GetAdminMcpOperationQuery(actor, applied))).Value.Status);
            Assert.Equal(AdminMcpOperationStatus.Pending, (await sender.Send(new GetAdminMcpOperationQuery(actor, recent))).Value.Status);
        }

        async Task<Guid> PrepareDraftAsync(Guid target, DateTimeOffset end) {
            await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
            ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
            Result<AdminMcpOperationModel> operation = await sender.Send(new PrepareAdminMcpOperationCommand(
                actor, target, AdminMcpOperationKind.ExtendManualPremium, "Retention check", end));
            Assert.True(operation.IsSuccess);
            return operation.Value.OperationId;
        }
    }
}
