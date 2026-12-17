using FoodDiary.Modules.Billing.Application;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class TelegramStarsIntakeBoundaryTests {
    [Fact]
    public void Purge_ReservesBillingBeforeUserDeletionAndNeverCallsProviders() {
        var services = new ServiceCollection();
        services.AddBillingApplication();
        ServiceDescriptor registration = Assert.Single(services, item => item.ServiceType == typeof(IUserPurgeGuard));
        Assert.Equal(ServiceLifetime.Scoped, registration.Lifetime);
        Type[] dependencies = [.. Assert.Single(registration.ImplementationType!.GetConstructors()).GetParameters()
            .Select(parameter => parameter.ParameterType)];
        Assert.Contains(typeof(IBillingTransactionLock), dependencies);
        Assert.Contains(typeof(IStarsRefundRecoveryReadRepository), dependencies);
        Assert.Contains(typeof(IBillingSettlementReadRepository), dependencies);
        Assert.DoesNotContain(typeof(IBillingProviderGatewayAccessor), dependencies);
        Assert.DoesNotContain(typeof(IBillingProviderGateway), dependencies);
    }

    [Fact]
    public void OrderedStarsIntake_CannotWaitForProviderCancellation() {
        string commands = ArchitectureTestPaths.FromRoot("Modules/Billing/Application/Commands");
        var callers = new List<string>();
        bool intakeFound = false;
        foreach (string path in SourceScanner.SourceFiles(commands)) {
            CompilationUnitSyntax syntax = CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetCompilationUnitRoot();
            foreach (ClassDeclarationSyntax type in syntax.DescendantNodes().OfType<ClassDeclarationSyntax>()) {
                string owner = type.Identifier.ValueText;
                if (type.DescendantNodes().OfType<ObjectCreationExpressionSyntax>().Any(creation =>
                    creation.Type.GetLastToken().ValueText is "RecoverStarsRefundCancellationCommand")) {
                    callers.Add(owner);
                }
                if (owner is not "ProcessTelegramStarsUpdateCommandHandler") {
                    continue;
                }
                intakeFound = true;
                Assert.DoesNotContain(type.DescendantNodes().OfType<IdentifierNameSyntax>(), identifier =>
                    identifier.Identifier.ValueText is "IBillingProviderGateway" or "IBillingProviderGatewayAccessor" or
                        "CancelSubscriptionAsync" or "CancelSubscriptionCommand" or "RecoverStarsRefundCancellationCommand");
            }
        }
        Assert.True(intakeFound);
        Assert.Equal(["ProcessBillingWebhookInboxCommandHandler"], callers, StringComparer.Ordinal);
    }
}
