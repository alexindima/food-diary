using System.Globalization;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ApplicationRepositorySources {
    // The fixture lives for one test class. A separate theory row reports each forbidden type.
    private readonly Lazy<(string Path, string Text)[]> _files = new(() =>
        [.. ModuleSourceCatalog.ApplicationFiles().Select(path => (path, File.ReadAllText(path)))]);

    public IEnumerable<string> FindReferences(string typeName) {
        Assert.NotEmpty(_files.Value);
        foreach ((string path, string text) in _files.Value) {
            if (!text.Contains(typeName, StringComparison.Ordinal)) {
                continue;
            }

            using var reader = new StringReader(text);
            int lineNumber = 0;
            while (reader.ReadLine() is { } line) {
                lineNumber++;
                if (line.Contains(typeName, StringComparison.Ordinal)) {
                    string relative = Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path);
                    yield return string.Create(CultureInfo.InvariantCulture, $"{relative}:{lineNumber}");
                }
            }
        }
    }
}
