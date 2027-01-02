namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
internal static class RepositoryFileDiscovery {
    // Prune before descent: filtering resulting files still traverses build worktrees
    // and package junctions, which can dwarf the actual repository.
    public static IEnumerable<string> EnumerateFiles(string root, string pattern) {
        if (!Directory.Exists(root)) {
            yield break;
        }

        // Local Playwright previews can contain full copies of the client tree.
        string playwrightOutput = Path.Combine(root, "output", "playwright");
        var pending = new Stack<string>();
        pending.Push(root);
        while (pending.TryPop(out string? directory)) {
            foreach (string file in Directory.EnumerateFiles(directory, pattern)) {
                yield return file;
            }

            foreach (string child in Directory.EnumerateDirectories(directory)) {
                string name = Path.GetFileName(child);
                if (child.Equals(playwrightOutput, StringComparison.OrdinalIgnoreCase) ||
                    name.Equals(".git", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals(".artifacts", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("bin", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("obj", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("node_modules", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals(".angular", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("test-results", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("playwright-report", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("coverage", StringComparison.OrdinalIgnoreCase)) {
                    continue;
                }

                pending.Push(child);
            }
        }
    }
}
