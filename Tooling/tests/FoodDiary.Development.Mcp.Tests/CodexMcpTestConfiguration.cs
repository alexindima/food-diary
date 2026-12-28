using System.Text.Json;
using ModelContextProtocol.Client;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
internal sealed record CodexMcpTestConfiguration(
    string Command,
    string[] Arguments,
    string[] ConfiguredArguments,
    string WorkingDirectory,
    string[] EnabledTools,
    bool Required,
    bool UsesConfiguredLauncher) {
    // The desktop can pin another checkout. Exercise the same launcher and
    // arguments against the repository that supplied this test assembly.
    public static CodexMcpTestConfiguration LoadForCheckout(string repositoryRoot, bool usePortableLauncher = false) =>
        Load(repositoryRoot, usePortableLauncher) with { WorkingDirectory = Path.GetFullPath(repositoryRoot) };

    public static CodexMcpTestConfiguration Load(string repositoryRoot, bool usePortableLauncher = false) {
        string configPath = Path.Combine(repositoryRoot, ".codex", "config.toml");
        string[] lines = File.ReadAllLines(configPath);
        const string section = "[mcp_servers.fooddiary_development]";
        int start = Array.FindIndex(lines, line => string.Equals(line.Trim(), section, StringComparison.Ordinal));
        if (start < 0) {
            throw new InvalidOperationException($"{section} was not found in {configPath}.");
        }

        Dictionary<string, string> values = [with(StringComparer.Ordinal)];
        for (int index = start + 1; index < lines.Length; index++) {
            string line = lines[index].Trim();
            if (line.Length > 0 && line[0] == '[') {
                break;
            }
            if (string.IsNullOrWhiteSpace(line) || line is ['#', ..]) {
                continue;
            }

            int separator = line.IndexOf('=', StringComparison.Ordinal);
            if (separator > 0) {
                values[line[..separator].Trim()] = line[(separator + 1)..].Trim();
            }
        }

        string command = JsonSerializer.Deserialize<string>(values["command"])
                         ?? throw new InvalidOperationException("MCP command is missing.");
        string[] configuredArguments = JsonSerializer.Deserialize<string[]>(values["args"])
                                       ?? throw new InvalidOperationException("MCP arguments are missing.");
        string[] arguments = configuredArguments;
        string configuredWorkingDirectory = JsonSerializer.Deserialize<string>(values["cwd"])
                                            ?? throw new InvalidOperationException("MCP cwd is missing.");
        string[] enabledTools = JsonSerializer.Deserialize<string[]>(values["enabled_tools"])
                                ?? throw new InvalidOperationException("MCP enabled_tools are missing.");
        bool required = bool.Parse(values["required"]);

        bool usesConfiguredLauncher = true;
        bool requiresPortableFallback = !OperatingSystem.IsWindows() &&
                                        (command.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase) ||
                                         string.Equals(command, "powershell.exe", StringComparison.OrdinalIgnoreCase));
        if (requiresPortableFallback || usePortableLauncher) {
            string serverAssembly = typeof(WikiRuntimeTelemetry).Assembly.Location;
            command = "dotnet";
            arguments = [serverAssembly];
            usesConfiguredLauncher = false;
        }

        return new CodexMcpTestConfiguration(
            command,
            arguments,
            configuredArguments,
            usesConfiguredLauncher
                ? Path.GetFullPath(Path.Combine(repositoryRoot, configuredWorkingDirectory))
                : Path.GetFullPath(repositoryRoot),
            enabledTools,
            required,
            usesConfiguredLauncher);
    }

    public StdioClientTransportOptions CreateTransportOptions(string name) => new() {
        Name = name,
        Command = Command,
        Arguments = Arguments,
        WorkingDirectory = WorkingDirectory,
        ShutdownTimeout = TimeSpan.FromSeconds(10),
    };
}
