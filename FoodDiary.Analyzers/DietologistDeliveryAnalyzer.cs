using System;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class DietologistDeliveryAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0041";
    private const string Email = "FoodDiary.Email.Contracts.Email.Common.";
    private const string Notifications = "FoodDiary.Modules.Notifications.";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Bind dietologist tasks and deliveries to the current relationship",
        "{0}", "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? task = start.Compilation.GetTypeByMetadataName("FoodDiary.Modules.Dietologist.Domain.Entities.ClientTask");
            INamedTypeSymbol? intent = start.Compilation.GetTypeByMetadataName(Notifications + "Contracts.Common.NotificationIntent");
            INamedTypeSymbol? email = start.Compilation.GetTypeByMetadataName(Email + "EmailMessage");
            INamedTypeSymbol? emailProcessor = start.Compilation.GetTypeByMetadataName("FoodDiary.Email.Infrastructure.Persistence.EmailOutboxProcessor");
            INamedTypeSymbol? pushProcessor = start.Compilation.GetTypeByMetadataName(
                Notifications + "Infrastructure.Persistence.NotificationWebPushOutboxProcessor");
            if (task is null && intent is null && email is null && emailProcessor is null && pushProcessor is null) {
                return;
            }
            INamedTypeSymbol? transport = start.Compilation.GetTypeByMetadataName(Email + "IEmailTransport");
            INamedTypeSymbol? invitationPolicy = start.Compilation.GetTypeByMetadataName(Email + "IInvitationEmailEligibility");
            INamedTypeSymbol? pushMessage = start.Compilation.GetTypeByMetadataName(Notifications + "PersistenceModel.NotificationWebPushOutboxMessage");
            INamedTypeSymbol? taskPolicy = start.Compilation.GetTypeByMetadataName(Notifications + "Contracts.Common.IClientTaskPushEligibility");

            start.RegisterOperationAction(action => {
                var creation = (IObjectCreationOperation)action.Operation;
                if (email is not null && SymbolEqualityComparer.Default.Equals(creation.Type, email) &&
                    creation.Arguments.Any(argument => argument.Parameter?.Name is "Purpose" &&
                        argument.Value.ConstantValue is { HasValue: true, Value: "dietologist_invitation" }) &&
                    !HasReference(creation.Arguments, "CorrelationId")) {
                    Report(action, "Pass the invitation id in CorrelationId when queuing an invitation email");
                }
            }, OperationKind.ObjectCreation);

            start.RegisterOperationAction(action => {
                var call = (IInvocationOperation)action.Operation;
                IMethodSymbol method = call.TargetMethod;
                switch (method.Name) {
                    case "Create" when SymbolEqualityComparer.Default.Equals(method.ContainingType, task):
                        if (!HasReference(call.Arguments, "invitationId")) {
                            Report(action, "Create the task with the locked invitation id");
                        }
                        break;
                    case "ClientTaskDueSoon" when SymbolEqualityComparer.Default.Equals(method.ContainingType, intent):
                        if (!HasReference(call.Arguments, "referenceId")) {
                            Report(action, "Bind the reminder to its task, invitation and deadline");
                        }
                        break;
                    case "RecordDeliveryAttempt" when pushProcessor is not null &&
                        SymbolEqualityComparer.Default.Equals(action.ContainingSymbol.ContainingType, pushProcessor) &&
                        SymbolEqualityComparer.Default.Equals(method.ContainingType, pushMessage):
                        if (!HasEligibilityGuard(call, taskPolicy)) {
                            Report(action, "Return early on a failed IClientTaskPushEligibility check before recording an attempt");
                        }
                        break;
                    case "SendAsync" when emailProcessor is not null &&
                        SymbolEqualityComparer.Default.Equals(action.ContainingSymbol.ContainingType, emailProcessor) &&
                        SymbolEqualityComparer.Default.Equals(method.ContainingType, transport):
                        if (!HasEligibilityGuard(call, invitationPolicy)) {
                            Report(action, "Return early on a failed IInvitationEmailEligibility check before calling the transport");
                        }
                        break;
                }
            }, OperationKind.Invocation);
        });
    }

    private static bool HasReference(ImmutableArray<IArgumentOperation> arguments, string name) {
        IArgumentOperation? argument = arguments.FirstOrDefault(item => string.Equals(item.Parameter?.Name, name, StringComparison.Ordinal));
        if (argument is null || argument.ArgumentKind == ArgumentKind.DefaultValue) {
            return false;
        }
        IOperation value = argument.Value;
        while (value is IConversionOperation conversion) {
            value = conversion.Operand;
        }
        return value is not IDefaultValueOperation &&
            (!value.ConstantValue.HasValue || !string.IsNullOrWhiteSpace(value.ConstantValue.Value as string));
    }

    private static bool HasEligibilityGuard(IInvocationOperation call, INamedTypeSymbol? policy) {
        // A policy in another callback, a discarded result or a check after delivery cannot guard this attempt.
        for (IOperation? parent = call.Parent; parent is not null; parent = parent.Parent) {
            if (parent is IAnonymousFunctionOperation or ILocalFunctionOperation) {
                break;
            }
            if (parent is IBlockOperation block && block.Operations.Any(statement =>
                statement.Syntax.Span.End < call.Syntax.SpanStart && GuardsDelivery(statement, policy))) {
                return true;
            }
        }
        return false;
    }

    private static bool GuardsDelivery(IOperation statement, INamedTypeSymbol? policy) {
        if (statement is IBlockOperation block) {
            return block.Operations.Any(item => GuardsDelivery(item, policy));
        }
        if (statement is not IConditionalOperation branch) {
            return false;
        }
        if (branch.Condition is IUnaryOperation {
                OperatorKind: UnaryOperatorKind.Not,
                Operand: IAwaitOperation { Operation: IInvocationOperation { TargetMethod.Name: "CanDeliverAsync" } check },
            } && SymbolEqualityComparer.Default.Equals(check.TargetMethod.ContainingType, policy) &&
            (branch.WhenTrue is IReturnOperation ||
                (branch.WhenTrue is IBlockOperation exit && exit.Operations.Length == 1 && exit.Operations[0] is IReturnOperation))) {
            return true;
        }
        return GuardsDelivery(branch.WhenTrue, policy);
    }

    private static void Report(OperationAnalysisContext action, string message) =>
        action.ReportDiagnostic(Diagnostic.Create(Rule, action.Operation.Syntax.GetLocation(), message));
}
