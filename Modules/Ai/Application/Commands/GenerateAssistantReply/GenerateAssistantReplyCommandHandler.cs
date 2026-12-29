using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateAssistantReply;
using FoodDiary.Modules.Ai.Contracts.Queries.CanDispatchAssistant;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Commands.GenerateAssistantReply;

public sealed class GenerateAssistantReplyCommandHandler(ISender sender, IAssistantClient client,
    IUserAiProfileReadService profiles, TimeProvider clock) : IRequestHandler<GenerateAssistantReplyCommand, AssistantReply> {
    public async Task<AssistantReply> Handle(GenerateAssistantReplyCommand request, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (AssistantContext.ExceedsLimit(request.ContextJson)) {
            return new AssistantReply("input_limit", CostMicrousd: 0);
        }
        if (request.Owner == Guid.Empty || request.OperationId == Guid.Empty || request.Language is not ("ru" or "en") ||
            !AssistantContext.TryRead(request.ContextJson, out string? safety)) {
            return new AssistantReply("invalid_input", CostMicrousd: 0);
        }

        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(90));
        CancellationToken token = deadline.Token;
        bool generating = false;
        try {
            Result<UserAiProfileModel> profile = await profiles.GetAiProfileAsync((UserId)request.Owner, token);
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (profile.IsFailure || profile.Value.UserId.Value != request.Owner || !profile.Value.HasAcceptedAiConsent ||
                !(profile.Value.HasAssignedPremium || AiQuotaWindow.Resolve(profile.Value, now).IsTrial)) {
                return new AssistantReply("unavailable", CostMicrousd: 0);
            }

            // Each transfer needs the owner's live grant, original operation and held monetary reservation.
            Task<bool> CanTransferAsync(CancellationToken ct) =>
                sender.Send(new CanDispatchAssistantQuery(request.Owner, request.OperationId), ct);
            if (safety is not null) {
                return await CanTransferAsync(token) ? AssistantSafety.Local(request.Language, safety)
                    : new AssistantReply("unavailable", CostMicrousd: 0);
            }

            if (client.AssistantModel is not AssistantBudget.Model) {
                return new AssistantReply("unpriced_model", CostMicrousd: 0);
            }
            string instructions = await sender.Send(new ResolveAiPromptQuery(AiPromptCatalog.Assistant, "en"), token);
            if (!string.Equals(instructions, AiPromptCatalog.AssistantPrompt, StringComparison.Ordinal)) {
                return new AssistantReply("version_unavailable", CostMicrousd: 0);
            }

            using var metrics = new AiOperationContext { Trial = !profile.Value.HasAssignedPremium };
            var input = new AssistantProviderRequest(instructions + "\nReply in " +
                (request.Language is "ru" ? "Russian." : "English."), request.ContextJson, CanTransferAsync);
            AssistantProviderResponse count = await client.CountAssistantAsync(input, token);
            if (count.Failure is not null || count.InputTokens is null or <= 0 or > AssistantBudget.MaxInputTokens) {
                return new AssistantReply(count.Failure ?? "input_limit", CostMicrousd: 0);
            }

            generating = true;
            AssistantProviderResponse response = await client.SendAssistantAsync(input, token);
            return Settle(response, request.Language);
        } catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
            return new AssistantReply("timeout", CostMicrousd: generating ? null : 0, AmbiguousCharge: generating);
        }
    }

    private static AssistantReply Settle(AssistantProviderResponse response, string language) {
        if (response.AmbiguousCharge || response.Usage is null) {
            bool unknown = response.AmbiguousCharge || response.Failure is null;
            return new AssistantReply(response.Failure ?? "usage_missing", CostMicrousd: unknown ? null : 0,
                PromptVersion: AiPromptCatalog.Assistant, AmbiguousCharge: unknown);
        }

        int input = response.Usage.InputTokens;
        int output = response.Usage.OutputTokens;
        if (input is <= 0 or > AssistantBudget.MaxInputTokens || output is < 0 or > AssistantBudget.MaxOutputTokens ||
            response.Usage.TotalTokens != (long)input + output) {
            return new AssistantReply("usage_mismatch", PromptVersion: AiPromptCatalog.Assistant, AmbiguousCharge: true);
        }

        // Charge the conservative 30-minute write rate for all input, including possible cache hits.
        // Round up once per dispatch. Completion tokens already include reasoning.
        long cost = (input + (4L * output) + 7L) / 8L;
        AssistantReply answer = response.Failure is null
            ? AssistantOutput.Parse(response.Output, language) : new AssistantReply(response.Failure);
        return answer with {
            InputTokens = input,
            OutputTokens = output,
            CostMicrousd = cost,
            PromptVersion = AiPromptCatalog.Assistant,
        };
    }
}
