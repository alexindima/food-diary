using System.Buffers.Binary;
using System.Diagnostics;
using System.IO.Pipes;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

if (args.Length == 1 && args[0] == "--http-dto-stdin") {
    HttpDtoInput input = JsonSerializer.Deserialize<HttpDtoInput>(Console.In.ReadToEnd(), new JsonSerializerOptions {
        PropertyNameCaseInsensitive = true,
    }) ?? new HttpDtoInput([]);
    var dtoOptions = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    Console.WriteLine(JsonSerializer.Serialize(input.Sources.ToDictionary(
        source => source.Id,
        source => ExtractHttpDtos(source.Path, source.Content),
        StringComparer.Ordinal), dtoOptions));
    return 0;
}

var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
MetadataReference[]? cachedReferences = null;
if (args is ["--worker" or "--start-worker", var pipeName, var timeout]) {
    if (!OperatingSystem.IsWindows() || !pipeName.StartsWith("fd-roslyn-", StringComparison.Ordinal) ||
        !Guid.TryParseExact(pipeName["fd-roslyn-".Length..], "N", out _) ||
        !int.TryParse(timeout, out int idleMs) || idleMs is < 1000 or > 300000) return 2;
    if (args[0] == "--start-worker") {
        // A detached Node child can still inherit the outer MCP client's stdout
        // on Windows. Allow only private standard streams into the idle worker.
        var start = new ProcessStartInfo(Environment.ProcessPath!) {
            ArgumentList = { typeof(Program).Assembly.Location, "--worker", pipeName, timeout },
            UseShellExecute = false,
            CreateNoWindow = true,
            InheritedHandles = [],
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        using var worker = Process.Start(start) ?? throw new InvalidOperationException("Failed to start Roslyn.");
        Console.WriteLine(worker.Id);
        return 0;
    }
    return await ServeAsync(pipeName, idleMs);
}

try {
    string? json = args is ["--stdin"] ? Console.In.ReadToEnd() : null;
    Console.WriteLine(JsonSerializer.Serialize(ExtractBatch(json, args, worker: false), options));
    return 0;
} catch (ArgumentException error) {
    Console.Error.WriteLine(error.Message);
    return 2;
}

List<ExtractionResult> ExtractBatch(string? json, string[] arguments, bool worker) {
    string[] paths;
    string[] contextPaths;
    bool semantic = true;
    bool hasOuterConcurrency = int.TryParse(Environment.GetEnvironmentVariable("LLM_WIKI_SMOKE_MAX_CONCURRENCY"), out int outerLimit);
    int outerConcurrency = hasOuterConcurrency
        ? Math.Clamp(outerLimit, 1, 8)
        : 1;
    int maximumConcurrency = Math.Min(4, Math.Max(1, Environment.ProcessorCount / outerConcurrency));
    if (hasOuterConcurrency) { maximumConcurrency = Math.Min(maximumConcurrency, outerConcurrency); }
    if (json is not null) {
        using JsonDocument input = JsonDocument.Parse(json);
        if (input.RootElement.ValueKind == JsonValueKind.Array) {
            paths = input.RootElement.Deserialize<string[]>() ?? [];
            contextPaths = paths;
        } else {
            paths = input.RootElement.GetProperty("paths").Deserialize<string[]>() ?? [];
            contextPaths = input.RootElement.TryGetProperty("contextPaths", out JsonElement context)
                ? context.Deserialize<string[]>() ?? paths
                : paths;
            semantic = !input.RootElement.TryGetProperty("semantic", out JsonElement semanticElement) || semanticElement.GetBoolean();
            if (input.RootElement.TryGetProperty("maxConcurrency", out JsonElement concurrencyElement)) {
                maximumConcurrency = Math.Clamp(concurrencyElement.GetInt32(), 1, 4);
            }
        }
    } else {
        paths = arguments;
        contextPaths = paths;
    }
    if (paths.Length == 0) {
        throw new ArgumentException("Pass one or more C# source paths.");
    }

    if (worker && (!semantic || paths.Length > 500 || contextPaths.Length > 800 ||
        !paths.All(IsLocalSource) || !contextPaths.All(IsLocalSource))) {
        throw new InvalidDataException("Invalid local semantic request.");
    }
    string[] uniqueContextPaths = contextPaths.Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    var parsedTrees = new SyntaxTree[uniqueContextPaths.Length];
    var parallelOptions = new ParallelOptions { MaxDegreeOfParallelism = maximumConcurrency };
    string[] referencePaths = semantic && cachedReferences is null
        ? ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
        : [];
    var references = cachedReferences ?? new MetadataReference[referencePaths.Length];
    // Share the worker budget and preserve both source and reference order.
    Parallel.For(0, uniqueContextPaths.Length + referencePaths.Length, parallelOptions, index => {
        if (index >= uniqueContextPaths.Length) {
            int referenceIndex = index - uniqueContextPaths.Length;
            references[referenceIndex] = MetadataReference.CreateFromFile(referencePaths[referenceIndex]);
            return;
        }
        string path = uniqueContextPaths[index];
        parsedTrees[index] = CSharpSyntaxTree.ParseText(File.ReadAllText(path), path: path);
    });
    Dictionary<string, SyntaxTree> trees = uniqueContextPaths
        .Select((path, index) => (Path: path, Tree: parsedTrees[index]))
        .ToDictionary(item => item.Path, item => item.Tree, StringComparer.OrdinalIgnoreCase);
    var results = new List<ExtractionResult>();
    if (!semantic) {
        var syntaxResults = new ExtractionResult[paths.Length];
        Parallel.For(0, paths.Length, parallelOptions, index => {
            string path = paths[index];
            syntaxResults[index] = Extract(path, trees[path], null, null);
        });
        // Indexed slots preserve the input order and every edge's existing order.
        results.AddRange(syntaxResults);
    } else {
        cachedReferences = references;
        HashSet<string> targetPaths = paths.ToHashSet(StringComparer.OrdinalIgnoreCase);
        // Only competing targets need project isolation. Context declarations are shared by every group.
        Dictionary<string, string> projectKeys = uniqueContextPaths.Where(targetPaths.Contains)
            .ToDictionary(path => path, ProjectKey, StringComparer.OrdinalIgnoreCase);
        // Keep the original per-project compilation identity and output order,
        // even when a small project finishes before an earlier, larger group.
        var groups = paths.GroupBy(path => projectKeys[path], StringComparer.OrdinalIgnoreCase).ToArray();
        var offsets = new int[groups.Length];
        for (int index = 1; index < groups.Length; index++) {
            offsets[index] = offsets[index - 1] + groups[index - 1].Count();
        }
        var semanticResults = new ExtractionResult[paths.Length];
        Parallel.For(0, groups.Length, parallelOptions, index => {
            var group = groups[index];
            int offset = offsets[index];
            SyntaxTree[] groupTrees = trees
                .Where(item => !projectKeys.TryGetValue(item.Key, out string? owner) || string.Equals(owner, group.Key, StringComparison.OrdinalIgnoreCase))
                .Select(item => item.Value)
                .ToArray();
            CSharpCompilation compilation = CSharpCompilation.Create($"LlmWiki.SemanticGraph.{offset}", groupTrees, references);
            foreach (string path in group) {
                semanticResults[offset++] = Extract(path, trees[path], compilation, group.Key);
            }
        });
        results.AddRange(semanticResults);
    }
    return results;
}

static bool IsLocalSource(string path) =>
    path.EndsWith(".cs", StringComparison.Ordinal) && !Path.IsPathRooted(path) &&
    !path.Contains(':') && !path.Split('/', '\\').Contains("..");

// One graph writer holds the checkout lock. Use a separate connection per
// request so a dropped client can never consume the next writer's response.
async Task<int> ServeAsync(string name, int idleMs) {
    try {
        using var pipe = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
        byte[] header = new byte[4];
        // A cancelled launch must not leave a long-lived unclaimed worker.
        int waitMs = Math.Min(5000, idleMs);
        while (true) {
            using (var idle = new CancellationTokenSource(waitMs)) {
                await pipe.WaitForConnectionAsync(idle.Token);
            }
            waitMs = idleMs;
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(60));
            CancellationToken token = deadline.Token;
            await pipe.ReadExactlyAsync(header, token);
            int size = BinaryPrimitives.ReadInt32LittleEndian(header);
            if (size is <= 0 or > 1048576) return 0;
            var payload = new byte[size];
            await pipe.ReadExactlyAsync(payload, token);

            // No more input is expected. On disconnect or timeout leave the
            // process, including the work on the background thread pool.
            Task<int> closed = pipe.ReadAsync(new byte[1], token).AsTask();
            Task<byte[]> extraction = Task.Run(() => {
                string json = System.Text.Encoding.UTF8.GetString(payload);
                return JsonSerializer.SerializeToUtf8Bytes(ExtractBatch(json, [], worker: true), options);
            }, token);
            if (await Task.WhenAny(closed, extraction) == closed) return 0;
            byte[] result = await extraction;
            if (result.Length > 128 * 1024 * 1024) return 2;
            BinaryPrimitives.WriteInt32LittleEndian(header, result.Length);
            await pipe.WriteAsync(header, token);
            await pipe.WriteAsync(result, token);
            // Disconnecting before the reader closes can discard buffered data.
            await closed;
            pipe.Disconnect();
        }
    } catch (OperationCanceledException) {
        return 0;
    } catch (Exception) {
        // No diagnostics or payloads persist in the background. The caller
        // retries through the regular extractor with its normal error stream.
        return 1;
    }
}

static ExtractionResult Extract(string path, SyntaxTree tree, CSharpCompilation? compilation, string? projectRoot) {
    var root = tree.GetRoot();
    SemanticModel? semanticModel = compilation?.GetSemanticModel(tree, ignoreAccessibility: true);
    var symbols = new List<GraphSymbol>();
    var edges = new List<GraphEdge>();

    BaseNamespaceDeclarationSyntax? namespaceDeclaration = root.DescendantNodes().OfType<BaseNamespaceDeclarationSyntax>().FirstOrDefault();
    if (namespaceDeclaration is not null) {
        string declaredNamespace = namespaceDeclaration.Name.ToString();
        AddEdge(edges, "declared-namespace", declaredNamespace, namespaceDeclaration, "high");
        string? expectedNamespace = ExpectedNamespace(path, projectRoot);
        if (expectedNamespace is not null && !string.Equals(declaredNamespace, expectedNamespace, StringComparison.Ordinal)) {
            AddEdge(edges, "namespace-path-mismatch", declaredNamespace, namespaceDeclaration, "high", expectedNamespace);
        }
    }

    foreach (var declaration in root.DescendantNodes().OfType<MemberDeclarationSyntax>()) {
        var symbol = declaration switch {
            BaseTypeDeclarationSyntax type => new GraphSymbol(TypeKind(type), type.Identifier.ValueText, TokenLine(type.Identifier)),
            DelegateDeclarationSyntax @delegate => new GraphSymbol("delegate", @delegate.Identifier.ValueText, TokenLine(@delegate.Identifier)),
            MethodDeclarationSyntax method => new GraphSymbol("method", method.Identifier.ValueText, TokenLine(method.Identifier)),
            ConstructorDeclarationSyntax constructor => new GraphSymbol("constructor", constructor.Identifier.ValueText, TokenLine(constructor.Identifier)),
            _ => null,
        };
        if (symbol is not null) {
            ISymbol? declared = semanticModel?.GetDeclaredSymbol(declaration);
            symbols.Add(symbol with { SymbolId = SymbolId(declared) ?? SyntacticSymbolId(declaration) });
        }
    }

    foreach (var directive in root.DescendantNodes().OfType<UsingDirectiveSyntax>()) {
        if (directive.Name is not null) AddEdge(edges, "namespace-import", directive.Name.ToString(), directive, "high");
    }
    foreach (var baseType in root.DescendantNodes().OfType<BaseTypeSyntax>()) {
        AddEdge(edges, "type-inheritance", baseType.Type.ToString(), baseType, "high");
        ITypeSymbol? resolvedBaseType = semanticModel?.GetTypeInfo(baseType.Type).Type;
        if (resolvedBaseType is not null) AddEdge(edges, "resolved-type-inheritance", baseType.Type.ToString(), baseType, "high", SymbolId(resolvedBaseType));
        if (baseType.Type is GenericNameSyntax generic && IsMediatorHandler(generic.Identifier.ValueText)) {
            foreach (var argument in generic.TypeArgumentList.Arguments) AddEdge(edges, "mediator-handler", argument.ToString(), argument, "high");
        }
    }
    foreach (var invocation in root.DescendantNodes().OfType<InvocationExpressionSyntax>()) {
        var name = InvocationName(invocation.Expression);
        if (name is null) continue;
        AddEdge(edges, "method-call", name, invocation, "high");
        IMethodSymbol? resolvedMethod = semanticModel?.GetSymbolInfo(invocation).Symbol as IMethodSymbol;
        if (resolvedMethod is not null) AddEdge(edges, "resolved-method-call", name, invocation, "high", SymbolId(resolvedMethod));
        if (name is "AddScoped" or "AddTransient" or "AddSingleton" or "AddKeyedScoped" or "AddKeyedTransient" or "AddKeyedSingleton") {
            var generic = invocation.Expression.DescendantNodesAndSelf().OfType<GenericNameSyntax>().LastOrDefault();
            if (generic is not null) {
                var arguments = generic.TypeArgumentList.Arguments;
                if (arguments.Count > 0) AddEdge(edges, "di-service", arguments[0].ToString(), invocation, "high");
                if (arguments.Count > 1) AddEdge(edges, "di-implementation", arguments[1].ToString(), invocation, "high");
            }
        } else if (name is "Send" or "Publish") {
            var created = invocation.ArgumentList.Arguments.SelectMany(argument => argument.DescendantNodesAndSelf().OfType<ObjectCreationExpressionSyntax>()).FirstOrDefault();
            if (created is not null) AddEdge(edges, "mediator-dispatch", created.Type.ToString(), invocation, "high");
        } else if (name is "MapGet" or "MapPost" or "MapPut" or "MapPatch" or "MapDelete") {
            AddFirstStringArgument(edges, "http-route", invocation);
        } else if (name is "CreateTable" or "DropTable" or "RenameTable") {
            AddNamedStringArgument(edges, "migration-table", invocation, "name");
        } else if (name is "AddColumn" or "DropColumn" or "RenameColumn" or "AlterColumn") {
            AddNamedStringArgument(edges, "migration-column", invocation, "table");
        }
    }
    foreach (var creation in root.DescendantNodes().OfType<ObjectCreationExpressionSyntax>()) {
        AddEdge(edges, "type-construction", creation.Type.ToString(), creation, "high");
        IMethodSymbol? constructor = semanticModel?.GetSymbolInfo(creation).Symbol as IMethodSymbol;
        if (constructor?.ContainingType is not null) AddEdge(edges, "resolved-type-construction", creation.Type.ToString(), creation, "high", SymbolId(constructor.ContainingType));
    }
    foreach (var attribute in root.DescendantNodes().OfType<AttributeSyntax>()) {
        var name = attribute.Name.ToString();
        if (name is "WriteGuarantee" or "WriteGuaranteeAttribute" &&
            attribute.Parent?.Parent is MethodDeclarationSyntax &&
            attribute.ArgumentList?.Arguments.FirstOrDefault()?.Expression is LiteralExpressionSyntax request &&
            request.IsKind(SyntaxKind.StringLiteralExpression)) {
            AddEdge(edges, "write-guarantee", request.Token.ValueText, attribute, "high");
        }
        if (name is "HttpGet" or "HttpPost" or "HttpPut" or "HttpPatch" or "HttpDelete" || name.EndsWith("Attribute", StringComparison.Ordinal) && name.StartsWith("Http", StringComparison.Ordinal)) {
            var value = attribute.ArgumentList?.Arguments.FirstOrDefault()?.Expression as LiteralExpressionSyntax;
            AddEdge(edges, "http-attribute", value?.Token.ValueText ?? name.Replace("Attribute", string.Empty, StringComparison.Ordinal), attribute, "high");
        }
    }
    foreach (var literal in root.DescendantNodes().OfType<LiteralExpressionSyntax>().Where(item => item.IsKind(SyntaxKind.StringLiteralExpression))) {
        string value = literal.Token.ValueText;
        if (!LooksLikeQualifiedName(value)) continue;
        AddEdge(edges, "qualified-name-literal", value, literal, "medium");
        InvocationExpressionSyntax? invocation = literal.Ancestors().OfType<InvocationExpressionSyntax>().FirstOrDefault();
        if (invocation is not null && invocation.ToString().Contains("Namespace", StringComparison.Ordinal)) {
            AddEdge(edges, "namespace-filter", value.TrimEnd('*').TrimEnd('.'), invocation, "high");
        }
    }

    var tokens = root.DescendantTokens()
        .Where(token => token.IsKind(SyntaxKind.IdentifierToken))
        .Select(token => token.ValueText)
        .Where(token => token.Length >= 3 && (char.IsUpper(token[0]) || token.EndsWith("Async", StringComparison.Ordinal)))
        .Distinct(StringComparer.Ordinal)
        .ToArray();
    return new ExtractionResult(path.Replace('\\', '/'), symbols, tokens, edges);
}

static string TypeKind(BaseTypeDeclarationSyntax declaration) => declaration switch {
    ClassDeclarationSyntax => "class",
    InterfaceDeclarationSyntax => "interface",
    RecordDeclarationSyntax record when record.ClassOrStructKeyword.IsKind(SyntaxKind.StructKeyword) => "record struct",
    RecordDeclarationSyntax => "record",
    StructDeclarationSyntax => "struct",
    EnumDeclarationSyntax => "enum",
    _ => "type",
};

static string ProjectKey(string path) {
    string? directory = Path.GetDirectoryName(Path.GetFullPath(path));
    while (!string.IsNullOrWhiteSpace(directory)) {
        if (Directory.EnumerateFiles(directory, "*.csproj", SearchOption.TopDirectoryOnly).Any()) return directory;
        directory = Path.GetDirectoryName(directory);
    }
    return Path.GetDirectoryName(path) ?? string.Empty;
}

static string? ExpectedNamespace(string path, string? projectRoot) {
    if (string.IsNullOrWhiteSpace(projectRoot)) return null;
    string? projectFile = Directory.EnumerateFiles(projectRoot, "*.csproj", SearchOption.TopDirectoryOnly).SingleOrDefault();
    string projectName = projectFile is null ? Path.GetFileName(projectRoot) : Path.GetFileNameWithoutExtension(projectFile);
    string? directory = Path.GetDirectoryName(Path.GetFullPath(path));
    if (directory is null) return projectName;
    string relative = Path.GetRelativePath(projectRoot, directory);
    return relative == "." ? projectName : $"{projectName}.{relative.Replace(Path.DirectorySeparatorChar, '.').Replace(Path.AltDirectorySeparatorChar, '.')}";
}

static bool LooksLikeQualifiedName(string value) {
    string normalized = value.TrimEnd('*').TrimEnd('.');
    string[] segments = normalized.Split('.', StringSplitOptions.RemoveEmptyEntries);
    return segments.Length >= 3 && segments.All(segment => SyntaxFacts.IsValidIdentifier(segment));
}

static bool IsMediatorHandler(string name) => name is "IRequestHandler" or "ICommandHandler" or "IQueryHandler" or "INotificationHandler";

static IReadOnlyDictionary<string, IReadOnlyDictionary<string, HttpDtoProperty>> ExtractHttpDtos(string path, string content) {
    SyntaxNode root = CSharpSyntaxTree.ParseText(content, path: path).GetRoot();
    var records = new Dictionary<string, IReadOnlyDictionary<string, HttpDtoProperty>>(StringComparer.Ordinal);
    foreach (TypeDeclarationSyntax declaration in root.DescendantNodes().OfType<TypeDeclarationSyntax>()) {
        var properties = new Dictionary<string, HttpDtoProperty>(StringComparer.Ordinal);
        if (declaration is RecordDeclarationSyntax { ParameterList: not null } record) {
            foreach (ParameterSyntax parameter in record.ParameterList.Parameters) {
                if (parameter.Type is null) continue;
                properties[SerializedName(parameter.Identifier.ValueText, parameter.AttributeLists)] = new HttpDtoProperty(
                    parameter.Type.ToString(),
                    parameter.Type is NullableTypeSyntax || parameter.Default is not null);
            }
        }
        foreach (PropertyDeclarationSyntax property in declaration.Members.OfType<PropertyDeclarationSyntax>()) {
            if (!property.Modifiers.Any(SyntaxKind.PublicKeyword)) continue;
            bool optional = property.Type is NullableTypeSyntax
                || property.Initializer is not null
                || !property.Modifiers.Any(SyntaxKind.RequiredKeyword);
            properties[SerializedName(property.Identifier.ValueText, property.AttributeLists)] = new HttpDtoProperty(
                property.Type.ToString(), optional);
        }
        records[declaration.Identifier.ValueText] = properties;
    }
    return records;
}

static string SerializedName(string name, SyntaxList<AttributeListSyntax> attributes) {
    AttributeSyntax? jsonName = attributes
        .SelectMany(list => list.Attributes)
        .FirstOrDefault(attribute => attribute.Name.ToString() is "JsonPropertyName" or "JsonPropertyNameAttribute"
            || attribute.Name.ToString().EndsWith(".JsonPropertyName", StringComparison.Ordinal)
            || attribute.Name.ToString().EndsWith(".JsonPropertyNameAttribute", StringComparison.Ordinal));
    if (jsonName?.ArgumentList?.Arguments.FirstOrDefault()?.Expression is LiteralExpressionSyntax literal
        && literal.IsKind(SyntaxKind.StringLiteralExpression)) {
        return literal.Token.ValueText;
    }
    return string.IsNullOrEmpty(name) ? name : char.ToLowerInvariant(name[0]) + name[1..];
}

static string? InvocationName(ExpressionSyntax expression) => expression switch {
    IdentifierNameSyntax identifier => identifier.Identifier.ValueText,
    GenericNameSyntax generic => generic.Identifier.ValueText,
    MemberAccessExpressionSyntax member => InvocationName(member.Name),
    _ => expression.DescendantNodesAndSelf().OfType<SimpleNameSyntax>().LastOrDefault()?.Identifier.ValueText,
};
static int TokenLine(SyntaxToken token) => token.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
static int NodeLine(SyntaxNode node) => node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
static string? SymbolId(ISymbol? symbol) => symbol switch {
    null => null,
    IMethodSymbol method => $"{SymbolId(method.ContainingType)}.{method.MetadataName}({string.Join(",", method.Parameters.Select(parameter => parameter.Type.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)))})",
    _ => symbol.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat),
};
static string? SyntacticSymbolId(MemberDeclarationSyntax declaration) {
    string? name = declaration switch {
        BaseTypeDeclarationSyntax type => type.Identifier.ValueText,
        DelegateDeclarationSyntax @delegate => @delegate.Identifier.ValueText,
        MethodDeclarationSyntax method => method.Identifier.ValueText,
        ConstructorDeclarationSyntax constructor => constructor.Identifier.ValueText,
        _ => null,
    };
    if (name is null) return null;
    string? namespaceName = declaration.Ancestors().OfType<BaseNamespaceDeclarationSyntax>().FirstOrDefault()?.Name.ToString();
    string[] containingTypes = declaration.Ancestors().OfType<BaseTypeDeclarationSyntax>().Reverse().Select(type => type.Identifier.ValueText).ToArray();
    string prefix = string.Join(".", new[] { namespaceName }.Where(value => !string.IsNullOrWhiteSpace(value)).Concat(containingTypes));
    return $"global::{(string.IsNullOrWhiteSpace(prefix) ? name : $"{prefix}.{name}")}";
}
static void AddEdge(List<GraphEdge> edges, string kind, string? target, SyntaxNode node, string confidence, string? targetId = null) {
    if (!string.IsNullOrWhiteSpace(target)) edges.Add(new GraphEdge(kind, target, NodeLine(node), node.ToString().Trim(), confidence, targetId));
}
static void AddFirstStringArgument(List<GraphEdge> edges, string kind, InvocationExpressionSyntax invocation) {
    var literal = invocation.ArgumentList.Arguments.FirstOrDefault()?.Expression as LiteralExpressionSyntax;
    AddEdge(edges, kind, literal?.Token.ValueText, invocation, "high");
}
static void AddNamedStringArgument(List<GraphEdge> edges, string kind, InvocationExpressionSyntax invocation, string name) {
    var argument = invocation.ArgumentList.Arguments.FirstOrDefault(item => item.NameColon?.Name.Identifier.ValueText == name);
    AddEdge(edges, kind, (argument?.Expression as LiteralExpressionSyntax)?.Token.ValueText, invocation, "high");
}

sealed record ExtractionResult(string Path, IReadOnlyList<GraphSymbol> Symbols, IReadOnlyList<string> Tokens, IReadOnlyList<GraphEdge> Edges);
sealed record GraphSymbol(string Kind, string Name, int Line, string? SymbolId = null);
sealed record GraphEdge(string Kind, string Target, int Line, string Evidence, string Confidence, string? TargetId = null);
sealed record HttpDtoInput(IReadOnlyList<HttpDtoSource> Sources);
sealed record HttpDtoSource(string Id, string Path, string Content);
sealed record HttpDtoProperty(string Type, bool Optional);
