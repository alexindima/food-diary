using System.Data.Common;
using System.Text.Json;
using System.Xml.Linq;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class PostgresConnectionConfigurationTests {
    [Theory]
    [InlineData("docker-compose.yml", "  db-init:")]
    [InlineData("docker-compose.yml", "  api:")]
    [InlineData("docker-compose.yml", "  api-green:")]
    [InlineData("docker-compose.yml", "  job-manager:")]
    [InlineData("docker-compose.yml", "  mail-relay:")]
    [InlineData("docker-compose.yml", "  mailrelay-db-init:")]
    [InlineData("docker-compose.yml", "  mail-inbox:")]
    [InlineData("docker-compose.yml", "  mailinbox-db-init:")]
    [InlineData("docker-compose.telegram-test.yml", "x-runtime: &runtime")]
    [InlineData("docker-compose.telegram-test.yml", "  mail-relay:")]
    [InlineData("docker-compose.telegram-test.yml", "  mail-db-init:")]
    [InlineData("Services/BugTriage/deployment/compose.yml", "  api:")]
    [InlineData("Services/BugTriage/deployment/compose.yml", "  initialize:")]
    public void ComposeConnections_DisableGssAndPreserveMailInboxTls(string file, string section) {
        string setting = ReadSection(file, section).Single(line =>
            line.StartsWith("ConnectionStrings__DefaultConnection:", StringComparison.Ordinal) ||
            line.StartsWith("ConnectionStrings__BugTriage:", StringComparison.Ordinal));
        int valueStart = setting.IndexOf(':', StringComparison.Ordinal) + 1;
        var options = new DbConnectionStringBuilder { ConnectionString = setting[valueStart..].Trim() };

        if (section is "  mail-inbox:" or "  mailinbox-db-init:") {
            Assert.Multiple(
                () => Assert.Equal("VerifyFull", options["SSL Mode"]),
                () => Assert.Equal("/run/mailinbox-postgres-ca/ca.crt", options["Root Certificate"]));
        }
        AssertGssDisabled(options);
    }

    [Fact]
    public void MailInboxHealthCheck_DisablesGssAndVerifiesServerCertificate() {
        string probe = ReadSection("docker-compose.yml", "  mailinbox-postgres:")
            .Single(line => line.StartsWith("test:", StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Contains("gssencmode=disable", probe, StringComparison.Ordinal),
            () => Assert.Contains("sslmode=verify-full", probe, StringComparison.Ordinal),
            () => Assert.Contains("sslrootcert=/run/postgresql-tls/ca.crt", probe, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/appsettings.json")]
    [InlineData("Services/MailInbox/FoodDiary.MailInbox.WebApi/appsettings.json")]
    [InlineData("Services/MailInbox/FoodDiary.MailInbox.WebApi/appsettings.Development.json")]
    [InlineData("Services/MailRelay/FoodDiary.MailRelay.WebApi/appsettings.json")]
    public void LocalDatabaseDefaults_DisableGss(string file) {
        using var settings = JsonDocument.Parse(File.ReadAllText(ArchitectureTestPaths.FromRoot(file)));
        string? connection = settings.RootElement.GetProperty("ConnectionStrings").GetProperty("DefaultConnection").GetString();
        Assert.NotNull(connection);
        AssertGssDisabled(new DbConnectionStringBuilder { ConnectionString = connection });
    }

    [Theory]
    [InlineData("Tooling/Testing/test.runsettings")]
    [InlineData("coverage.runsettings")]
    public void TestDatabaseConnections_DefaultToGssDisabled(string file) {
        var settings = XDocument.Load(ArchitectureTestPaths.FromRoot(file));
        Assert.Equal("disable", settings.Root?.Element("RunConfiguration")?.Element("EnvironmentVariables")?.Element("PGGSSENCMODE")?.Value);
    }

    private static IEnumerable<string> ReadSection(string file, string section) {
        int indentation = section.Length - section.TrimStart().Length;
        return File.ReadLines(ArchitectureTestPaths.FromRoot(file))
            .SkipWhile(line => !string.Equals(line, section, StringComparison.Ordinal))
            .Skip(1)
            .TakeWhile(line => string.IsNullOrWhiteSpace(line) || line.Length - line.TrimStart().Length > indentation)
            .Select(line => line.Trim());
    }

    private static void AssertGssDisabled(DbConnectionStringBuilder options) {
        Assert.True(options.TryGetValue("GSS Encryption Mode", out object? mode), "PostgreSQL connections must explicitly disable GSS negotiation.");
        Assert.Equal("Disable", mode);
    }
}
