namespace FoodDiary.Presentation.Api.Policies;

public static class PresentationPolicyNames {
    public const string ConfirmAdminCredentialsPolicyName = "PresentationConfirmAdminCredentials";
    public const string AuthRateLimitPolicyName = "PresentationAuthRateLimit";
    public const string PasswordLoginRateLimitPolicyName = "PresentationPasswordLoginRateLimit";
    public const string PasskeyLoginRateLimitPolicyName = "PresentationPasskeyLoginRateLimit";
    public const string GoogleLoginRateLimitPolicyName = "PresentationGoogleLoginRateLimit";
    public const string TelegramLoginRateLimitPolicyName = "PresentationTelegramLoginRateLimit";
    public const string TelegramOperationsRateLimitPolicyName = "PresentationTelegramOperationsRateLimit";
    public const string AuthConfigurationRateLimitPolicyName = "PresentationAuthConfigurationRateLimit";
    public const string SessionRestoreRateLimitPolicyName = "PresentationSessionRestoreRateLimit";
    public const string SessionLogoutRateLimitPolicyName = "PresentationSessionLogoutRateLimit";
    public const string ImagesRateLimitPolicyName = "PresentationImagesRateLimit";
    public const string AiRateLimitPolicyName = "PresentationAiRateLimit";
    public const string WebhookRateLimitPolicyName = "PresentationWebhookRateLimit";
    public const string ClientTelemetryRateLimitPolicyName = "PresentationClientTelemetryRateLimit";
    public const string MarketingAttributionRateLimitPolicyName = "PresentationMarketingAttributionRateLimit";
    public const string TestDeliveryRateLimitPolicyName = "PresentationTestDeliveryRateLimit";
    public const string WearableRateLimitPolicyName = "PresentationWearableRateLimit";
    public const string FoodDataRateLimitPolicyName = "PresentationFoodDataRateLimit";
    public const string SecretVerificationRateLimitPolicyName = "PresentationSecretVerificationRateLimit";
    public const string BillingRateLimitPolicyName = "PresentationBillingRateLimit";
    public const string ExportRateLimitPolicyName = "PresentationExportRateLimit";
    public const string AdminAiUsageCachePolicyName = "PresentationAdminAiUsageCache";
    public const string UserScopedCachePolicyName = "PresentationUserScopedCache";
}
