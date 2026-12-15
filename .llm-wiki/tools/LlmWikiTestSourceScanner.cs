using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace LlmWiki.TestDiscovery {
    public sealed class ScanResult {
        public Dictionary<string, string> Contents { get; set; } = new Dictionary<string, string>(StringComparer.Ordinal);
        public List<string> Direct { get; } = new List<string>();
        public List<string> Declared { get; } = new List<string>();
        public HashSet<string> MemberTests { get; } = new HashSet<string>(StringComparer.Ordinal);
        internal Dictionary<string, string> References { get; } = new Dictionary<string, string>(StringComparer.Ordinal);
    }

    public static class Scanner {
        // Only the self-contained scan can overlap planner work. The behavior
        // pass below reuses the result dictionary after this task has finished.
        public static Task<ScanResult> ScanAsync(string repositoryRoot, string[] roots, Regex[] patterns, Regex[] declaredPatterns) {
            return Task.Run(() => Scan(repositoryRoot, roots, patterns, declaredPatterns));
        }

        public static ScanResult Scan(string repositoryRoot, string[] roots, Regex[] patterns, Regex[] declaredPatterns) {
            return Scan(repositoryRoot, roots, patterns, declaredPatterns, null, false, true);
        }

        public static ScanResult Scan(string repositoryRoot, string[] roots, Regex[] patterns, Regex[] declaredPatterns, Dictionary<string, string> contents, bool csharpOnly, bool identifiersOnly = false) {
            var result = new ScanResult { Contents = contents ?? new Dictionary<string, string>(StringComparer.Ordinal) };
            var excluded = new HashSet<string>(new[] { "bin", "obj", ".artifacts", "node_modules" }, StringComparer.OrdinalIgnoreCase);
            var suffix = new Regex(@"\.(spec|test)\.ts$", RegexOptions.IgnoreCase);
            var inventory = new List<FileInfo>();
            var options = new EnumerationOptions {
                AttributesToSkip = FileAttributes.Hidden | FileAttributes.System,
                IgnoreInaccessible = true,
                MatchCasing = MatchCasing.CaseInsensitive,
                MatchType = MatchType.Win32
            };
            foreach (var root in roots) {
                var absolute = Path.Combine(repositoryRoot, root);
                if (!Directory.Exists(absolute)) { continue; }
                var directories = new Stack<DirectoryInfo>();
                directories.Push(new DirectoryInfo(absolute));
                while (directories.Count > 0) {
                    var directory = directories.Pop();
                    foreach (var file in directory.EnumerateFiles("*", options)) {
                        if (!string.Equals(file.Extension, ".cs", StringComparison.OrdinalIgnoreCase) && (csharpOnly || !suffix.IsMatch(file.Name))) { continue; }
                        inventory.Add(file);
                    }
                    foreach (var child in directory.EnumerateDirectories("*", options)) {
                        if (excluded.Contains(child.Name) || (child.Attributes & FileAttributes.ReparsePoint) != 0) { continue; }
                        directories.Push(child);
                    }
                }
            }
            var texts = new string[inventory.Count];
            var direct = new bool[inventory.Count];
            var declared = new bool[inventory.Count];
            var references = new string[inventory.Count];
            var hasOuterConcurrency = int.TryParse(Environment.GetEnvironmentVariable("LLM_WIKI_SMOKE_MAX_CONCURRENCY"), out var outerLimit);
            var outerConcurrency = hasOuterConcurrency ? Math.Max(1, Math.Min(8, outerLimit)) : 1;
            var concurrency = Math.Min(4, Math.Max(1, Environment.ProcessorCount / outerConcurrency));
            if (hasOuterConcurrency) { concurrency = Math.Min(concurrency, outerConcurrency); }
            Parallel.For(0, inventory.Count, new ParallelOptions { MaxDegreeOfParallelism = concurrency }, index => {
                var file = inventory[index];
                string content;
                // Captured contents are read-only during the parallel pass.
                if (!result.Contents.TryGetValue(file.FullName, out content)) { content = File.ReadAllText(file.FullName); }
                texts[index] = content;
                if (!Matches(patterns, content)) { return; }
                // Parse only candidates. Keep the original text for subsequent behavior queries.
                if (identifiersOnly && file.Extension.Equals(".cs", StringComparison.OrdinalIgnoreCase)) {
                    content = Identifiers(content);
                    references[index] = content;
                }
                direct[index] = Matches(patterns, content);
                declared[index] = direct[index] && Matches(declaredPatterns, content);
            });
            for (var index = 0; index < inventory.Count; index++) {
                var file = inventory[index];
                result.Contents[file.FullName] = texts[index];
                if (!direct[index]) { continue; }
                var relative = file.FullName.Substring(repositoryRoot.Length + 1).Replace('\\', '/');
                result.Direct.Add(relative);
                if (references[index] != null) { result.References[relative] = references[index]; }
                if (declared[index]) { result.Declared.Add(relative); }
            }
            return result;
        }

        // Use the captured inventory. Only syntax nodes establish links, never
        // a filename in a comment, a fixture string or a route prefix alone.
        public static string[] FocusedTests(string root, Dictionary<string, string> sources, ScanResult scan) {
            var declarations = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            var interfaceSubjects = new Dictionary<string, string>(StringComparer.Ordinal);
            var guarantees = new Dictionary<string, string>(StringComparer.Ordinal);
            var endpoints = new Dictionary<(string Verb, string Route), string>();
            var companions = new Dictionary<string, (string Source, string Namespace, HashSet<string> Methods)>(StringComparer.Ordinal);
            var bySource = new SortedDictionary<string, Dictionary<string, int>>(StringComparer.Ordinal);
            foreach (var source in sources) {
                var unit = CSharpSyntaxTree.ParseText(source.Value).GetCompilationUnitRoot();
                bySource[source.Key] = new Dictionary<string, int>(StringComparer.Ordinal);
                foreach (var type in unit.DescendantNodes().OfType<TypeDeclarationSyntax>()) {
                    string name = type.Identifier.ValueText;
                    if (!declarations.TryGetValue(name, out var owners)) {
                        declarations[name] = owners = new List<string>();
                    }
                    owners.Add(source.Key);
                    if (type is InterfaceDeclarationSyntax && name.StartsWith("I", StringComparison.Ordinal)) {
                        // Keep at least two subject words when dropping the interface role.
                        var subject = Words(name).SkipLast(1).ToArray();
                        if (subject.Length >= 2) { interfaceSubjects[name] = string.Concat(subject); }
                    }
                    var ns = type.Ancestors().OfType<BaseNamespaceDeclarationSyntax>().FirstOrDefault()?.Name.ToString();
                    if (ns != null && name == Path.GetFileNameWithoutExtension(source.Key) &&
                        type.Modifiers.Any(modifier => modifier.ValueText == "static")) {
                        var methods = type.DescendantNodes().OfType<MethodDeclarationSyntax>()
                            .Select(method => method.Identifier.ValueText).ToHashSet(StringComparer.Ordinal);
                        if (methods.Count != 0) { companions[name + "Tests"] = (source.Key, ns, methods); }
                    }
                    if (ns != null && name.EndsWith("Command", StringComparison.Ordinal)) {
                        guarantees[ns + "." + name] = source.Key;
                    }
                    if (type.BaseList != null) {
                        foreach (var handler in type.BaseList.Types.Select(t => t.Type).OfType<GenericNameSyntax>()) {
                            if (handler.Identifier.ValueText != "ICommandHandler") { continue; }
                            string request = handler.TypeArgumentList.Arguments[0].ToString();
                            foreach (var scope in unit.Usings.Select(u => u.Name?.ToString()).Append(ns)) {
                                if (scope != null) { guarantees[scope + "." + request] = source.Key; }
                            }
                        }
                    }
                    if (!name.EndsWith("Controller", StringComparison.Ordinal)) { continue; }
                    foreach (var endpoint in ControllerEndpoints(type)) { endpoints[endpoint] = source.Key; }
                }
            }
            void Add(string source, string test, int score) {
                if (!bySource.TryGetValue(source, out var candidates)) {
                    bySource[source] = candidates = new Dictionary<string, int>(StringComparer.Ordinal);
                }
                if (!candidates.TryGetValue(test, out int existing) || existing < score) { candidates[test] = score; }
            }
            foreach (var entry in scan.References) {
                string test = entry.Key;
                string file = Path.GetFileNameWithoutExtension(test);
                if (!file.Contains("Tests", StringComparison.Ordinal)) { continue; }
                // Extension invocations need not mention the static class. Require a
                // matching test owner, explicit namespace import and a real call.
                if (companions.TryGetValue(file, out var companion)) {
                    var unit = CSharpSyntaxTree.ParseText(scan.Contents[Path.GetFullPath(Path.Combine(root, test))]).GetCompilationUnitRoot();
                    if (unit.Usings.Any(u => u.Name?.ToString() == companion.Namespace) &&
                        unit.DescendantNodes().OfType<InvocationExpressionSyntax>().Any(call =>
                            call.Expression is MemberAccessExpressionSyntax member && companion.Methods.Contains(member.Name.Identifier.ValueText))) {
                        Add(companion.Source, test, 60);
                        scan.MemberTests.Add(test);
                    }
                }
                foreach (string symbol in entry.Value.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries).Distinct()) {
                    if (!declarations.TryGetValue(symbol, out var owners)) { continue; }
                    foreach (string source in owners) {
                        bool local = source.StartsWith("Modules/", StringComparison.Ordinal) &&
                            test.StartsWith("Modules/" + source.Split('/')[1] + "/tests/", StringComparison.Ordinal);
                        bool operation = local && file.Contains('.') && Words(file.Substring(file.LastIndexOf('.') + 1))
                            .Except(new[] { "Command", "Query", "Handler", "Service" }).Intersect(Words(symbol)).Any();
                        bool namedSubject = interfaceSubjects.TryGetValue(symbol, out var subject) &&
                            (file == subject + "Tests" || file == subject + "IntegrationTests");
                        Add(source, test, (file == symbol + "Tests" || file == symbol + "IntegrationTests" ? 50 : 0) +
                            (local ? 20 : 0) + (operation || namedSubject ? 30 : 0) +
                            (file.StartsWith(symbol, StringComparison.Ordinal) ? 10 : 0));
                    }
                }
            }
            if (guarantees.Count != 0 || endpoints.Count != 0) {
                var requests = guarantees.Keys.Select(k => k.Substring(k.LastIndexOf('.') + 1)).Distinct().ToArray();
                var suffixes = endpoints.Keys.Select(k => k.Route.Split('}').Last()).Distinct().ToArray();
                foreach (var item in scan.Contents) {
                    if (!item.Key.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) { continue; }
                    bool hasMarker = requests.Length != 0 && item.Value.Contains("WriteGuarantee", StringComparison.Ordinal) &&
                        requests.Any(request => item.Value.Contains(request, StringComparison.Ordinal));
                    bool hasRoute = suffixes.Length != 0 && item.Value.Contains("/api/", StringComparison.Ordinal) &&
                        suffixes.Any(suffix => item.Value.Contains(suffix, StringComparison.Ordinal));
                    if (!hasMarker && !hasRoute) { continue; }
                    string test = item.Key.Substring(root.Length + 1).Replace('\\', '/');
                    var unit = CSharpSyntaxTree.ParseText(item.Value).GetCompilationUnitRoot();
                    var matches = new HashSet<(string Verb, string Route)>();
                    foreach (var method in unit.DescendantNodes().OfType<MethodDeclarationSyntax>()) {
                        var attributes = method.AttributeLists.SelectMany(l => l.Attributes).ToArray();
                        if (!attributes.Any(a => a.Name.ToString().EndsWith("Fact", StringComparison.Ordinal) ||
                            a.Name.ToString().EndsWith("Theory", StringComparison.Ordinal))) { continue; }
                        foreach (var marker in attributes.Where(a => a.Name.ToString() == "WriteGuarantee")) {
                            if (guarantees.TryGetValue(Literal(marker) ?? "", out string owner)) { Add(owner, test, 45); }
                        }
                        if (!hasRoute) { continue; }
                        foreach (var endpoint in HttpCalls(method)) {
                            if (endpoints.ContainsKey(endpoint)) { matches.Add(endpoint); }
                        }
                    }
                    // Prefer suites exercising several endpoints over shared setup
                    // calls, and keep transport and direct controller evidence distinct.
                    foreach (var group in matches.GroupBy(endpoint => endpoints[endpoint])) {
                        var owner = Path.GetFileNameWithoutExtension(group.Key).Replace("Controller", "").TrimEnd('s');
                        bool named = owner.Length >= 4 && Path.GetFileName(test).StartsWith(owner, StringComparison.Ordinal);
                        Add(group.Key + "#http", test, 35 + Math.Min(5, group.Count()) + (named ? 6 : 0));
                    }
                }
            }
            // Give each input a turn before a large partial suite gets a second place.
            return bySource.Values.SelectMany(group => group.OrderByDescending(p => p.Value)
                .ThenBy(p => p.Key, StringComparer.Ordinal).Select((p, index) => (p.Key, p.Value, index)))
                .OrderBy(p => p.index).ThenByDescending(p => p.Value).Select(p => p.Key).Distinct().ToArray();
        }

        private static IEnumerable<string> Words(string name) =>
            Regex.Matches(name, @"[A-Z][a-z0-9]+").Cast<Match>().Select(match => match.Value);

        private static IEnumerable<(string, string)> ControllerEndpoints(TypeDeclarationSyntax type) {
            foreach (var route in type.AttributeLists.SelectMany(l => l.Attributes).Where(a => a.Name.ToString() == "Route")) {
                string prefix = Literal(route);
                if (string.IsNullOrEmpty(prefix)) { continue; }
                foreach (var method in type.Members.OfType<MethodDeclarationSyntax>()) {
                    foreach (var attribute in method.AttributeLists.SelectMany(l => l.Attributes)) {
                        string http = attribute.Name.ToString();
                        if (!http.StartsWith("Http", StringComparison.Ordinal)) { continue; }
                        string suffix = Literal(attribute);
                        if (suffix == null && attribute.ArgumentList?.Arguments.Count > 0) { continue; }
                        string path = (prefix.Trim('/') + "/" + suffix).TrimEnd('/');
                        if (path.Replace("{version:apiVersion}", "").Contains('{')) { continue; }
                        yield return (http.Substring(4), path);
                    }
                }
            }
        }

        private static IEnumerable<(string, string)> HttpCalls(MethodDeclarationSyntax method) {
            foreach (var call in method.DescendantNodes().OfType<InvocationExpressionSyntax>()) {
                if (!(call.Expression is MemberAccessExpressionSyntax member)) { continue; }
                var verb = Regex.Match(member.Name.Identifier.ValueText, @"^(Get|Post|Put|Delete|Patch)(?:AsJson|FromJson)?Async$");
                if (!verb.Success) { continue; }
                if (!(call.ArgumentList.Arguments.FirstOrDefault()?.Expression is LiteralExpressionSyntax literal)) { continue; }
                string path = literal.Token.ValueText.Split('?')[0].Trim('/');
                yield return (verb.Groups[1].Value, Regex.Replace(path, @"^api/v\d+/", "api/v{version:apiVersion}/"));
            }
        }

        private static string Literal(AttributeSyntax attribute) =>
            (attribute.ArgumentList?.Arguments.FirstOrDefault()?.Expression as LiteralExpressionSyntax)?.Token.ValueText;

        public static bool HasIdentifier(string content, HashSet<string> identifiers) {
            foreach (var token in CSharpSyntaxTree.ParseText(content).GetRoot().DescendantTokens()) {
                if (token.RawKind == (int)SyntaxKind.IdentifierToken && identifiers.Contains(token.ValueText)) { return true; }
            }
            return false;
        }

        private static string Identifiers(string content) {
            var names = new System.Text.StringBuilder();
            foreach (var token in CSharpSyntaxTree.ParseText(content).GetRoot().DescendantTokens()) {
                if (token.RawKind == (int)SyntaxKind.IdentifierToken) { names.AppendLine(token.ValueText); }
            }
            return names.ToString();
        }

        private static bool Matches(Regex[] patterns, string content) {
            if (patterns == null) { return false; }
            foreach (var pattern in patterns) { if (pattern != null && pattern.IsMatch(content)) { return true; } }
            return false;
        }
    }
}
