using FoodDiary.Testing.Assertions;
using FoodDiary.Testing;
using FoodDiary.Results;
using FoodDiary.Modules.AiPromptTemplates.Application.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Domain.Entities;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class AiPromptAdministrationServiceTests {
    [Fact]
    public async Task UpsertAsync_ReturnsSnapshotThatCannotMutateTheOwnedTemplate() {
        var template = AiPromptTemplate.Create("system", "en", "original", isActive: true);
        IAiPromptTemplateWriteRepository repository = Substitute.For<IAiPromptTemplateWriteRepository>();
        repository.GetByKeyAsync("system", "en", Arg.Any<CancellationToken>()).Returns(template);
        ISender service = RequestTestSender.Create(new UpsertAiPromptCommandHandler(repository));

        var original = new AiPromptTemplateReadModel(template.Id.Value, template.Key, template.Locale, template.PromptText,
            template.Version, template.IsActive, template.CreatedOnUtc, template.ModifiedOnUtc);
        AiPromptTemplateReadModel model = ResultAssert.Success(await service.Send(
            new UpsertAiPromptCommand("system", "en", "updated", IsActive: true, ExpectedRevision: original.Revision), CancellationToken.None));
        template.Update("later owner edit", isActive: false);

        Assert.Multiple(
            () => Assert.Equal(template.Id.Value, model.Id),
            () => Assert.Equal("updated", model.PromptText),
            () => Assert.True(model.IsActive),
            () => Assert.Equal(2, model.Version));
        await repository.Received(1).GetByKeyAsync("system", "en", Arg.Any<CancellationToken>());
        await repository.Received(1).UpdateAsync(template, Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("different")]
    public async Task UpsertAsync_MissingOrStaleRevision_LeavesStoredPromptAndHistoryUnchanged(string? expectedRevision) {
        var template = AiPromptTemplate.Create("system", "en", "original", isActive: false);
        IAiPromptTemplateWriteRepository repository = Substitute.For<IAiPromptTemplateWriteRepository>();
        repository.GetByKeyAsync("system", "en", Arg.Any<CancellationToken>()).Returns(template);
        var handler = new UpsertAiPromptCommandHandler(repository);

        Result<AiPromptTemplateReadModel> result = await handler.Handle(
            new UpsertAiPromptCommand("system", "en", "attempted", IsActive: true, ExpectedRevision: expectedRevision), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Ai.PromptRevisionConflict", result.Error.Code);
        Assert.Equal("original", template.PromptText);
        Assert.False(template.IsActive);
        Assert.Empty(template.Revisions);
        await repository.DidNotReceive().UpdateAsync(Arg.Any<AiPromptTemplate>(), Arg.Any<CancellationToken>());
        await repository.DidNotReceive().AddAsync(Arg.Any<AiPromptTemplate>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task UpsertAsync_ExpectedRevisionForMissingTemplate_DoesNotCreateIt() {
        IAiPromptTemplateWriteRepository repository = Substitute.For<IAiPromptTemplateWriteRepository>();
        var handler = new UpsertAiPromptCommandHandler(repository);

        Result<AiPromptTemplateReadModel> result = await handler.Handle(
            new UpsertAiPromptCommand("system", "en", "attempted", IsActive: true, ExpectedRevision: "old"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Ai.PromptRevisionConflict", result.Error.Code);
        await repository.DidNotReceive().AddAsync(Arg.Any<AiPromptTemplate>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public void Revision_IsStableAtDatabasePrecisionAndCoversActivityAndTemplateIdentity() {
        var prompt = new AiPromptTemplateReadModel(Guid.NewGuid(), "system", "en", "original", 1, IsActive: true,
            DateTime.UnixEpoch, DateTime.UnixEpoch.AddTicks(19));
        Assert.Equal(prompt.Revision, (prompt with { ModifiedOnUtc = DateTime.UnixEpoch.AddTicks(10) }).Revision);
        Assert.NotEqual(prompt.Revision, (prompt with { ModifiedOnUtc = DateTime.UnixEpoch.AddTicks(20) }).Revision, StringComparer.Ordinal);
        Assert.NotEqual(prompt.Revision, (prompt with { IsActive = false }).Revision, StringComparer.Ordinal);
        Assert.NotEqual(prompt.Revision, (prompt with { Id = Guid.NewGuid() }).Revision, StringComparer.Ordinal);
        Assert.NotEqual(prompt.Revision, (prompt with { PromptText = "different" }).Revision, StringComparer.Ordinal);
    }
}
