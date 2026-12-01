using FoodDiary.Web.Api.Extensions;
using FoodDiary.Web.Api.Options;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.Tests.Options;

[ExcludeFromCodeCoverage]
public sealed class AdminDashboardSmokeOptionsTests {
    private const string ValidCredentials = "{\"email\":\"fixture@example.test\",\"password\":\"sample\"}";

    [Theory]
    [InlineData(null)]
    [InlineData("relative-credentials.json")]
    public void ReadCredentials_RequiresAnAbsolutePath(string? path) {
        var options = new AdminDashboardSmokeOptions { CredentialsPath = path };

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => options.ReadCredentials());

        Assert.Contains("absolute credentials file path", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("{\"email\":\"fixture@example.test\",\"password\":\"sample\",\"other\":true}")]
    [InlineData("{\"email\":\"fixture@example.test\",\"password\":17}")]
    [InlineData("{\"email\":\"fixture@example.test\",\"password\":\" \"}")]
    public void ReadCredentials_RejectsInvalidContentWithASanitizedError(string content) {
        AssertInvalidFile(content);
    }

    [Fact]
    public void ReadCredentials_RejectsOversizedFile() {
        AssertInvalidFile(ValidCredentials.PadRight(4097));
    }

    [Theory]
    [InlineData(128)]
    [InlineData(4096)]
    public void ReadCredentials_AcceptsOnlyTheConfiguredEmailAndPasswordFromAPrivateFile(int fileSize) {
        using var file = new CredentialsFile(ValidCredentials.PadRight(fileSize));
        var options = new AdminDashboardSmokeOptions { CredentialsPath = file.FilePath };

        Assert.Equal(("fixture@example.test", "sample"), options.ReadCredentials());
    }

    [Fact]
    public void ReadCredentials_RejectsMissingFileWithASanitizedError() {
        var options = new AdminDashboardSmokeOptions { CredentialsPath = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName()) };

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => options.ReadCredentials());

        Assert.Equal("AdminMcp dashboard smoke requires a private credentials file with email and password.", error.Message);
    }

    [Fact]
    public void ReadCredentials_RejectsGroupReadableUnixFile() {
        if (OperatingSystem.IsWindows()) {
            return;
        }

        using var file = new CredentialsFile(ValidCredentials);
        File.SetUnixFileMode(file.FilePath, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead);

        Assert.Throws<InvalidOperationException>(() => new AdminDashboardSmokeOptions { CredentialsPath = file.FilePath }.ReadCredentials());
    }

    [Fact]
    public void ReadCredentials_RejectsSymbolicLinksToValidPrivateFilesOnUnix() {
        if (OperatingSystem.IsWindows()) {
            return;
        }

        using var file = new CredentialsFile(ValidCredentials);
        string link = file.FilePath + ".link";
        try {
            File.CreateSymbolicLink(link, file.FilePath);
            var options = new AdminDashboardSmokeOptions { CredentialsPath = link };

            InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => options.ReadCredentials());

            Assert.Equal("AdminMcp dashboard smoke requires a private credentials file with email and password.", error.Message);
        } finally {
            File.Delete(link);
        }
    }

    [Theory]
    [InlineData(true, "https://web.example.test/", "dedicated account")]
    [InlineData(false, "https://web.example.test/extra", "valid main web origin")]
    public void RegistrationRejectsInvalidAccountOrOriginBeforeReadingCredentials(bool useOperator, string webOrigin, string message) {
        var operatorId = Guid.NewGuid();
        Guid smokeId = useOperator ? operatorId : Guid.NewGuid();
        IConfiguration config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["AdminMcp:DashboardSmoke:Enabled"] = "true",
            ["AdminMcp:DashboardSmoke:UserId"] = smokeId.ToString("D"),
        }).Build();
        var services = new ServiceCollection();

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() =>
            services.AddAdminDashboardSmoke(config, operatorId, new Uri(webOrigin), development: false));

        Assert.Contains(message, error.Message, StringComparison.Ordinal);
        Assert.Empty(services);
    }

    private static void AssertInvalidFile(string content) {
        using var file = new CredentialsFile(content);
        var options = new AdminDashboardSmokeOptions { CredentialsPath = file.FilePath };

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => options.ReadCredentials());

        Assert.Equal("AdminMcp dashboard smoke requires a private credentials file with email and password.", error.Message);
    }

    [ExcludeFromCodeCoverage]
    private sealed class CredentialsFile : IDisposable {
        public CredentialsFile(string content) {
            FilePath = Path.GetTempFileName();
            if (!OperatingSystem.IsWindows()) {
                File.SetUnixFileMode(FilePath, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }
            File.WriteAllText(FilePath, content);
        }

        public string FilePath { get; }

        public void Dispose() => File.Delete(FilePath);
    }
}
