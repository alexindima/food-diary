# AI internal application ports

Own provider, quota, job-store and repository ports, internal models and errors.
Use project-and-folder namespaces. Reference owner Contracts for public DTOs; never
re-export repository/provider capability through Contracts. Administration services
and completed-recognition reads live in Modules/Ai/Contracts.
Implementations remain in AI Application and Infrastructure.

RecipeImport owns the internal text-source and video-processing ports, their result models and RecipeSourceUrlPolicy. Keep attribution and download normalization distinct. Only a download may unwrap a VK link, and its target must pass the same URL checks. The transport retains connection-time network validation.

IAiUsageQuery is the internal immutable usage-reporting port implemented in host ReadModel.Composition; it does not expose aggregate writes.

Use `AiPromptTemplates.Contracts.Prompts.AiPromptCatalog` for draft text and variable validation. Keep sample input checks and preview rendering ports in Ai.

Recognition queries, completed-result readers and notifications consume IFoodRecognitionJobReader. IFoodRecognitionJobStore owns creation, completed-job deletion and worker mutations; do not expose a combined read/write port.
