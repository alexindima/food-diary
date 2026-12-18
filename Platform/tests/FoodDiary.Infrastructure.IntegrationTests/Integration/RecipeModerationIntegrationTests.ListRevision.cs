using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class RecipeModerationIntegrationTests {
    [RequiresDockerFact]
    public async Task PendingDraft_SummaryCannotAuthorizeReplacingUnseenStepsAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("list-revision@example.test", "hash");
        var live = Recipe.Create(owner.Id, "Published", 2, visibility: Visibility.Public);
        live.AddStep(1, "Published step");
        db.AddRange(owner, live);
        await db.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(db.Database.GetConnectionString()!, CreateProviderStub("OpenAi"));
        RecipeModel initial = await ReadListAsync();
        Assert.False(string.IsNullOrWhiteSpace(initial.Revision));
        RecipeModel staged = await ReplacePendingAsync(provider, owner.Id, live.Id.Value, "Proposed");
        RecipeModel summary = await ReadListAsync();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        RecipeModel editor = ResultAssert.Success(await scope.ServiceProvider
            .GetRequiredService<IRequestHandler<GetRecipeByIdQuery, Result<RecipeModel>>>()
            .Handle(new GetRecipeByIdQuery(owner.Id.Value, live.Id.Value, IncludePublic: false), CancellationToken.None));
        Assert.Equal("Published step", Assert.Single(summary.Steps).Instruction);
        Assert.Equal("Cook and serve.", Assert.Single(editor.Steps).Instruction);
        Assert.Equal(editor.PublicationRevisionId, summary.PublicationRevisionId);
        Assert.NotNull(editor.PublicationRevisionId);
        Assert.False(string.IsNullOrWhiteSpace(editor.Revision));
        Assert.Equal(staged.Revision, editor.Revision);
        Assert.Null(summary.Revision);

        async Task<RecipeModel> ReadListAsync() {
            await using AsyncServiceScope queryScope = provider.CreateAsyncScope();
            PagedResponse<RecipeModel> list = ResultAssert.Success(await queryScope.ServiceProvider
                .GetRequiredService<IRequestHandler<GetRecipesQuery, Result<PagedResponse<RecipeModel>>>>()
                .Handle(new GetRecipesQuery(owner.Id.Value, 1, 10, Search: null, IncludePublic: false), CancellationToken.None));
            return Assert.Single(list.Data);
        }
    }
}
