using System.Text.Json;
using System.Security.Cryptography;
using System.Text;
using System.Xml.Linq;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class PersistenceCapabilityTests {
    [Fact]
    public void Scanner_TracksSerializedSessions() {
        const string source = "using FoodDiary.Persistence.Abstractions; class Probe(IModuleSessionCoordinator coordinator) { public System.Threading.Tasks.Task Run() => coordinator.ExecuteSerializedAsync(\"key\", token => System.Threading.Tasks.Task.FromResult(true)); }";
        IReadOnlyDictionary<string, string[]> capabilities = PersistenceCapabilityScanner.Scan([("Probe.cs", source)]);
        Assert.Equal(["context:ExecuteSerializedAsync"], capabilities["Probe.cs"]);
    }

    [Fact]
    public void Scanner_TracksContextCreationThroughFactoryContract() {
        const string source = "using FoodDiary.Persistence.Abstractions; using Microsoft.EntityFrameworkCore; class Owner(DbContextOptions<Owner> options) : DbContext(options); class Probe(IModuleContextFactory factory) { public Owner Create() => factory.CreateModuleContext<Owner>(options => new Owner(options)); }";
        IReadOnlyDictionary<string, string[]> capabilities = PersistenceCapabilityScanner.Scan([("Probe.cs", source)]);
        Assert.Contains("context:CreateModuleContext", capabilities["Probe.cs"], StringComparer.Ordinal);
    }

    [Fact]
    public void Scanner_TracksCoordinatedTransactions() {
        const string source = "using FoodDiary.Persistence.Abstractions; class Probe(IModuleTransactionCoordinator coordinator) { public async System.Threading.Tasks.Task Run() { _ = coordinator.CurrentTransaction; await coordinator.ExecuteAsync((transaction, token) => System.Threading.Tasks.Task.FromResult(true)); } }";
        IReadOnlyDictionary<string, string[]> capabilities = PersistenceCapabilityScanner.Scan([("Probe.cs", source)]);
        Assert.Equal(["context:CurrentTransaction", "context:ExecuteAsync"], capabilities["Probe.cs"]);
    }

    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = true };

    [Theory]
    [InlineData("Modules/Admin/Infrastructure/Persistence/AdminImpersonationSessionRepository.cs", "DbSet<AdminImpersonationSession>")]
    [InlineData("Modules/Billing/Infrastructure/Persistence/BillingPaymentRepository.cs", "DbSet<BillingPayment>")]
    [InlineData("Modules/Billing/Infrastructure/Persistence/BillingSubscriptionRepository.cs", "DbSet<BillingSubscription>")]
    [InlineData("Modules/Billing/Infrastructure/Persistence/BillingWebhookEventRepository.cs", "DbSet<BillingWebhookEvent>")]
    [InlineData("Modules/AiPromptTemplates/Infrastructure/Persistence/AiPromptTemplateRepository.cs", "DbSet<AiPromptTemplate>")]
    [InlineData("Modules/EmailTemplates/Infrastructure/Persistence/EmailTemplateRepository.cs", "DbSet<EmailTemplate>")]
    [InlineData("Modules/Notifications/Infrastructure/Persistence/NotificationRepository.cs", "DbSet<Notification>")]
    [InlineData("Modules/Notifications/Infrastructure/Persistence/NotificationReadStatusRepository.cs", "DbSet<Notification>")]
    [InlineData("Modules/Notifications/Infrastructure/Persistence/WebPushSubscriptionRepository.cs", "DbSet<WebPushSubscription>")]
    public void SimpleOwnerRepositories_DependsOnReviewedEntitySetInsteadOfSharedContext(string relativePath, string expectedSet) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath));

        Assert.Contains(expectedSet, source, StringComparison.Ordinal);
        Assert.DoesNotContain("FoodDiaryDbContext", source, StringComparison.Ordinal);
    }

    [Fact]
    public void ModuleAdapters_UseOnlyReviewedPersistenceCapabilities() {
        (string Path, string Source)[] sources = [.. ModuleSourceCatalog.InfrastructureFiles()
            .Where(path => Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path).StartsWith($"Modules{Path.DirectorySeparatorChar}", StringComparison.Ordinal)
                || Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path).StartsWith($"FoodDiary.ReadModel.Composition{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
            .Where(path => !path.Contains($"{Path.DirectorySeparatorChar}Model{Path.DirectorySeparatorChar}", StringComparison.Ordinal)
                && !path.Contains($"{Path.DirectorySeparatorChar}PersistenceModel{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
            .Select(path => (Path: Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path).Replace('\\', '/'), Source: File.ReadAllText(path)))];
        IReadOnlyDictionary<string, string[]> actual = PersistenceCapabilityScanner.Scan(
            sources.Select(source => (source.Path, WithProjectUsings(source.Path, source.Source))));
        string manifestPath = ArchitectureTestPaths.FromRoot("docs", "architecture", "persistence-capabilities.json");
        using var manifest = JsonDocument.Parse(File.ReadAllText(manifestPath));
        var expected = manifest.RootElement.GetProperty("adapters").EnumerateObject().ToDictionary(
            entry => entry.Name,
            entry => entry.Value.GetProperty("capabilities").EnumerateArray().Select(value => value.GetString()!).Order(StringComparer.Ordinal).ToArray(),
            StringComparer.Ordinal);
        string[] violations = [.. actual.Keys.Union(expected.Keys, StringComparer.Ordinal).Order(StringComparer.Ordinal)
            .Where(path => !actual.GetValueOrDefault(path, []).SequenceEqual(expected.GetValueOrDefault(path, []), StringComparer.Ordinal))
            .Select(path => $"{path}: actual [{string.Join(", ", actual.GetValueOrDefault(path, []))}], reviewed [{string.Join(", ", expected.GetValueOrDefault(path, []))}]")];
        if (violations.Length > 0) {
            string artifactDirectory = ArchitectureTestPaths.FromRoot(".artifacts", "architecture-improvements");
            Directory.CreateDirectory(artifactDirectory);
            File.WriteAllText(Path.Combine(artifactDirectory, "persistence-access.actual.json"), JsonSerializer.Serialize(actual, JsonOptions));
        }
        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
        Assert.All(manifest.RootElement.GetProperty("adapters").EnumerateObject(), adapter =>
            Assert.False(string.IsNullOrWhiteSpace(adapter.Value.GetProperty("reason").GetString()), $"{adapter.Name}: missing review reason"));
        foreach ((string path, string[] capabilities) in actual) {
            Assert.DoesNotContain(capabilities, capability => capability.StartsWith("unresolved:", StringComparison.Ordinal));
            // Reviewed technical exceptions can outlive a context dependency. Check those hashes too.
            if (!capabilities.Any(capability => capability.StartsWith("context:", StringComparison.Ordinal)) &&
                !manifest.RootElement["adapters"][path].TryGetProperty("technicalSourceSha256", out _)) { continue; }
            string source = sources.Single(candidate => candidate.Path.Equals(path, StringComparison.Ordinal)).Source;
            string normalized = source.Replace("\r\n", "\n", StringComparison.Ordinal).Trim();
            string fingerprint = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(normalized)));
            string reviewed = manifest.RootElement["adapters"][path]["technicalSourceSha256"].GetString()!;
            Assert.True(fingerprint.Equals(reviewed, StringComparison.Ordinal),
                $"{path}: review SQL, ChangeTracker and context escape paths after this change; technicalSourceSha256={fingerprint}");
        }
    }

    [Fact]
    public void CompilerTechnicalExceptions_ExactlyMatchReviewedManifest() {
        using var manifest = JsonDocument.Parse(File.ReadAllText(
            ArchitectureTestPaths.FromRoot("docs", "architecture", "persistence-capabilities.json")));
        string[] expected = [.. manifest.RootElement.GetProperty("adapters").EnumerateObject()
            .Where(adapter => adapter.Value.TryGetProperty("technicalSourceSha256", out _))
            .Select(adapter => adapter.Value.GetProperty("technicalSourceSha256").GetString() + " " + adapter.Name)
            .Order(StringComparer.Ordinal)];
        string[] actual = [.. File.ReadAllLines(ArchitectureTestPaths.FromRoot("docs", "architecture", "persistence-technical-sources.txt"))
            .Where(line => !string.IsNullOrWhiteSpace(line)).Order(StringComparer.Ordinal)];
        Assert.Equal(expected, actual);
    }

    private static string WithProjectUsings(string relativePath, string source) {
        string[] segments = relativePath.Split('/');
        string projectDirectory = string.Equals(segments[0], "FoodDiary.ReadModel.Composition", StringComparison.Ordinal)
            ? ArchitectureTestPaths.FromRoot(segments[0])
            : ArchitectureTestPaths.FromRoot(segments[0], segments[1], "Infrastructure");
        string project = Directory.GetFiles(projectDirectory, "*.csproj").Single();
        string[] imports = [.. XDocument.Load(project).Descendants("Using").Select(element => {
            Assert.Null(element.Attribute("Alias"));
            Assert.Null(element.Attribute("Static"));
            return $"using {element.Attribute("Include")!.Value};";
        })];
        return string.Join(Environment.NewLine, imports) + Environment.NewLine + source;
    }

    [Theory]
    [InlineData("await db.Users.AsNoTracking().ExecuteDeleteAsync();", "write:User")]
    [InlineData("var users = db.Users.AsNoTracking(); await users.ExecuteUpdateAsync(x => x.SetProperty(u => u.IsActive, false));", "write:User")]
    [InlineData("db.Users.Add(User.Create(\"user@example.com\", \"hash\"));", "write:User")]
    [InlineData("var users = db.Set<User>();", "tracked:User")]
    [InlineData("await db.SaveChangesAsync();", "context:SaveChangesAsync")]
    [InlineData("await db.Users.Where(u => db.Users.AsNoTracking().Any()).ToListAsync();", "tracked:User")]
    [InlineData("var users = db.Users.AsNoTracking(); users = users.AsTracking(); await users.ToListAsync();", "tracked:User")]
    [InlineData("var users = db.Users.AsNoTracking(); if (DateTime.UtcNow.Ticks > 0) { users = db.Users; } await users.ToListAsync();", "tracked:User")]
    public void Scanner_DetectsCapabilityEscalationIncludingQueryAliases(string body, string expected) {
        string source = "using FoodDiary.Infrastructure.Persistence; using FoodDiary.Modules.Users.Domain.Entities; using Microsoft.EntityFrameworkCore; using System.Threading.Tasks; class Probe(FoodDiaryDbContext db) { public async Task RunAsync() { " + body + " } }";
        IReadOnlyDictionary<string, string[]> actual = PersistenceCapabilityScanner.Scan([("probe.cs", source)]);
        Assert.Contains(expected, actual["probe.cs"], StringComparer.Ordinal);
    }

    [Fact]
    public void Scanner_RecognizesModuleEntitiesWithoutRootDbSets() {
        const string source = "using FoodDiary.Modules.AiPromptTemplates.Domain.Entities; using Microsoft.EntityFrameworkCore; class Probe(DbSet<AiPromptRevision> revisions) { public object Read() => revisions.AsNoTracking(); }";
        IReadOnlyDictionary<string, string[]> actual = PersistenceCapabilityScanner.Scan([("probe.cs", source)]);
        Assert.Equal(["entity:AiPromptRevision"], actual["probe.cs"], StringComparer.Ordinal);
    }

    [Fact]
    public void NoTrackingRead_DoesNotReceiveWriteOrTrackedCapabilities() {
        const string source = "using FoodDiary.Infrastructure.Persistence; using Microsoft.EntityFrameworkCore; class Probe(FoodDiaryDbContext db) { public object Read() => db.Users.AsNoTracking(); }";
        IReadOnlyDictionary<string, string[]> actual = PersistenceCapabilityScanner.Scan([("probe.cs", source)]);
        Assert.Equal(["entity:User"], actual["probe.cs"], StringComparer.Ordinal);
    }

    [Theory]
    [InlineData("var users = db.Users.AsNoTracking(); await users.ToListAsync();")]
    [InlineData("var users = db.Users.AsNoTracking(); if (DateTime.UtcNow.Ticks > 0) { users = users.Where(user => user.IsActive); } await users.ToListAsync();")]
    [InlineData("var users = db.Users.AsNoTracking(); var filtered = users.Where(user => user.IsActive); await filtered.ToListAsync();")]
    public void NoTrackingAliases_PreserveReadOnlyCapabilities(string body) {
        string source = "using FoodDiary.Infrastructure.Persistence; using Microsoft.EntityFrameworkCore; class Probe(FoodDiaryDbContext db) { public async Task ReadAsync() { " + body + " } }";
        IReadOnlyDictionary<string, string[]> actual = PersistenceCapabilityScanner.Scan([("probe.cs", source)]);
        Assert.Equal(["entity:User"], actual["probe.cs"], StringComparer.Ordinal);
    }
}
