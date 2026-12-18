using System.Collections.Immutable;
using Microsoft.CodeAnalysis;

namespace FoodDiary.Analyzers.Tests;

public sealed partial class ReadReliabilityAnalyzerTests {
    [Theory]
    [InlineData("ClientTask.Create()", true)]
    [InlineData("ClientTask.Create(default)", true)]
    [InlineData("ClientTask.Create(locked)", false)]
    [InlineData("NotificationIntent.ClientTaskDueSoon(null)", true)]
    [InlineData("NotificationIntent.ClientTaskDueSoon(\"  \")", true)]
    [InlineData("NotificationIntent.ClientTaskDueSoon(reference)", false)]
    [InlineData("new EmailMessage(Purpose: Invitation)", true)]
    [InlineData("new EmailMessage(CorrelationId: null, Purpose: Invitation)", true)]
    [InlineData("new EmailMessage(Purpose: Invitation, CorrelationId: reference)", false)]
    [InlineData("new EmailMessage(Purpose: \"receipt\")", false)]
    [InlineData("Other.ClientTaskDueSoon(null)", false)]
    public async Task DietologistProducerBindsTaskAndInvitationReferencesAsync(string expression, bool reported) {
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeDietologistProducerAsync(expression);
        Assert.Equal(reported ? 1 : 0, diagnostics.Length);
        Assert.All(diagnostics, diagnostic => Assert.Equal(DietologistDeliveryAnalyzer.DiagnosticId, diagnostic.Id));
    }

    [Fact]
    public async Task DietologistDeliverySkipsGeneratedAndDisabledCodeAsync() {
        const string unbound = "ClientTask.Create()";
        Assert.Empty(await AnalyzeDietologistProducerAsync(unbound, enabled: false));
        Assert.Empty(await AnalyzeDietologistProducerAsync(unbound, path: "Producer.g.cs"));
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzeDietologistProducerAsync(
        string expression, bool enabled = true, string path = "Producer.cs") =>
        AnalyzeAsync(new DietologistDeliveryAnalyzer(), $$"""
            using System;
            using FoodDiary.Modules.Dietologist.Domain.Entities;
            using FoodDiary.Modules.Notifications.Contracts.Common;
            using FoodDiary.Email.Contracts.Email.Common;
            namespace FoodDiary.Modules.Dietologist.Domain.Entities {
                static class ClientTask { public static void Create(Guid? invitationId = null) { } }
            }
            namespace FoodDiary.Modules.Notifications.Contracts.Common {
                static class NotificationIntent { public static void ClientTaskDueSoon(string referenceId) { } }
            }
            namespace FoodDiary.Email.Contracts.Email.Common {
                record EmailMessage(string Purpose = "other", string CorrelationId = null);
            }
            static class Other { public static void ClientTaskDueSoon(string referenceId) { } }
            class Producer {
                const string Invitation = "dietologist_invitation";
                void Run(Guid locked, string reference) { {{expression}}; }
            }
            """, enabled, path);

    [Theory]
    [InlineData("await transport.SendAsync();", true)]
    [InlineData("await invitations.CanDeliverAsync(); await transport.SendAsync();", true)]
    [InlineData("await transport.SendAsync(); if (!await invitations.CanDeliverAsync()) return;", true)]
    [InlineData("if (!await tasks.CanDeliverAsync()) return; await transport.SendAsync();", true)]
    [InlineData("if (invitation) { if (!await invitations.CanDeliverAsync()) { return; } } await transport.SendAsync();", false)]
    public async Task DietologistEmailsRequireARecipientEligibilityGuardBeforeTransportAsync(string body, bool reported) {
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeDietologistProcessorAsync(body, string.Empty);
        Assert.Equal(reported ? 1 : 0, diagnostics.Length);
        Assert.All(diagnostics, diagnostic => Assert.Equal(DietologistDeliveryAnalyzer.DiagnosticId, diagnostic.Id));
    }

    [Theory]
    [InlineData("message.RecordDeliveryAttempt();", true)]
    [InlineData("if (!await invitations.CanDeliverAsync()) return; message.RecordDeliveryAttempt();", true)]
    [InlineData("if (!await tasks.CanDeliverAsync()) { } message.RecordDeliveryAttempt();", true)]
    [InlineData("if (reminder) { if (!await tasks.CanDeliverAsync()) return; } message.RecordDeliveryAttempt();", false)]
    public async Task DietologistPushRequiresTheTaskGuardInsideEachAttemptAsync(string body, bool reported) {
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeDietologistProcessorAsync(string.Empty, body);
        Assert.Equal(reported ? 1 : 0, diagnostics.Length);
        Assert.All(diagnostics, diagnostic => Assert.Equal(DietologistDeliveryAnalyzer.DiagnosticId, diagnostic.Id));
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzeDietologistProcessorAsync(string email, string push) =>
        AnalyzeAsync(new DietologistDeliveryAnalyzer(), $$"""
            using System;
            using System.Threading.Tasks;
            using FoodDiary.Modules.Notifications.Contracts.Common;
            using FoodDiary.Modules.Notifications.PersistenceModel;
            using FoodDiary.Email.Contracts.Email.Common;
            namespace FoodDiary.Email.Contracts.Email.Common {
                interface IInvitationEmailEligibility { Task<bool> CanDeliverAsync(); }
                interface IEmailTransport { Task SendAsync(); }
            }
            namespace FoodDiary.Modules.Notifications.Contracts.Common {
                interface IClientTaskPushEligibility { Task<bool> CanDeliverAsync(); }
            }
            namespace FoodDiary.Modules.Notifications.PersistenceModel {
                class NotificationWebPushOutboxMessage { public void RecordDeliveryAttempt() { } }
            }
            namespace FoodDiary.Email.Infrastructure.Persistence {
                partial class EmailOutboxProcessor {
                    async Task DeliverAsync(bool invitation, IInvitationEmailEligibility invitations,
                        IClientTaskPushEligibility tasks, IEmailTransport transport) {
                        {{email}}
                    }
                }
            }
            namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence {
                partial class NotificationWebPushOutboxProcessor {
                    async Task RunAsync(bool reminder, IInvitationEmailEligibility invitations,
                        IClientTaskPushEligibility tasks, NotificationWebPushOutboxMessage message) {
                        if (!await tasks.CanDeliverAsync()) return;
                        Func<Task> attempt = async () => { {{push}} };
                        await attempt();
                    }
                }
            }
            """, enabled: true, path: "Delivery.cs");
}
