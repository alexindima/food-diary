# AI consumer contracts

Own usage and scenario queries, preview and prompt testing requests and completed recognition queries,
with their immutable DTOs. Use project-and-folder namespaces and preserve operation semantics.
Reference AiPromptTemplates.Contracts for the template read model in each scenario. Keep provider-specific drafts and schema metadata here. Never expose aggregates,
job stores, provider clients or quota repositories here. The scheduler uses ProcessNextFoodRecognitionCommand; its implementation remains in Application.

Admin dispatches administration requests; Meals dispatches GetCompletedFoodRecognitionQuery. This query must retain ownership, completion and nutrition/vision consistency checks; GetFoodRecognitionQuery is not a substitute.
Moving these types does not change authorization, consent, quota, prompts, provider
requests, cancellation or serialized meal-creation/replay behavior. Implementations
remain in AI Application/Infrastructure. Deploy a coordinated rebuild.
