[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
# A checkout may itself live below excluded directory names. Only descendants
# of its own Git root should be subject to generator exclusions.
$previousSandbox = $env:LLM_WIKI_SMOKE_EXTERNAL_SANDBOX
try {
    $fixtureParent = Join-Path (Get-LlmWikiSmokeSandboxRoot -RepositoryRoot $repositoryRoot -IndependentRepository) '.artifacts/tests'
    $env:LLM_WIKI_SMOKE_EXTERNAL_SANDBOX = $fixtureParent
    $fixture = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'catalog-controllers' -IndependentRepository
} finally { $env:LLM_WIKI_SMOKE_EXTERNAL_SANDBOX = $previousSandbox }
function Write-ControllerFixture([string]$Path, [string]$Content) {
    $absolute = Join-Path $fixture $Path
    $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($absolute))
    [IO.File]::WriteAllText($absolute, $Content, [Text.UTF8Encoding]::new($false))
}
try {
    foreach ($name in @('Build-LlmWikiCatalog.ps1','Build-LlmWikiModulePages.ps1','Build-LlmWikiDomainDataIndex.ps1',
        'Build-LlmWikiSymbolIndex.ps1','Build-LlmWikiConfigurationIndex.ps1','Build-LlmWikiSensitiveDataIndex.ps1',
        'LlmWikiSourceInventory.ps1','LlmWikiIndexCache.ps1','LlmWikiJson.ps1','LlmWikiGitPaths.ps1','LlmWikiProcess.ps1')) {
        Write-ControllerFixture ".llm-wiki/tools/$name" ([IO.File]::ReadAllText((Join-Path $PSScriptRoot $name)))
    }
    Write-ControllerFixture 'Directory.Build.props' '<Project><PropertyGroup><TargetFramework>net11.0</TargetFramework></PropertyGroup></Project>'
    Write-ControllerFixture 'FoodDiary.Web.Client/angular.json' '{"projects":{}}'
    Write-ControllerFixture 'docs/architecture/module-dependencies.json' '{"modules":{"Probe":[],"Other":[]}}'
    Write-ControllerFixture 'docs/architecture/backend-modules.json' '{"inventory":{"totalModules":2,"folderModules":2,"extractedModules":0},"modules":{"Probe":{"role":"fixture","physicalIsolation":"module-root","enforcement":"fixture","ownedEntities":[],"sourceMappings":{"logicalRoot":"Modules/Probe","applicationProjects":["Modules/Probe/Application"],"abstractionAreas":["Modules/Probe/Application.Abstractions"]}},"Other":{"role":"fixture","physicalIsolation":"module-root","enforcement":"fixture","ownedEntities":[],"sourceMappings":{"logicalRoot":"Modules/Other"}}}}'
    Write-ControllerFixture '.llm-wiki/tools/LlmWikiNativeCompilation.ps1' 'function Get-LlmWikiCompiledToolType { param($RepositoryRoot,$SourceFile,$ClassName); return $null }'
    Write-ControllerFixture '.llm-wiki/tools/Get-LlmWikiContractConsumers.ps1' 'param($Contract,$SourceTextByPath,$Format); "{}"'
    Write-ControllerFixture '.llm-wiki/generated/.gitkeep' ''
    $controller = '[Route("api/probe") ] public class ProbeController { [HttpGet("item")] public void Read() {} }'.Replace('") ]','")]')
    $expected = @(
        'Modules/Probe/Presentation/Controllers/ProbeController.cs'
        'Modules/Probe/Presentation/Controllers/DifferentlyNamedController.cs'
        'Modules/Other/Presentation/Controllers/ProbeForeignController.cs'
        'moved/service/api/ProbeController.cs'
        'FoodDiary.Presentation.Api/ProbeController.cs'
    )
    Write-ControllerFixture 'Modules/Probe/Presentation/FoodDiary.Modules.Probe.Presentation.csproj' '<Project Sdk="Microsoft.NET.Sdk" />'
    Write-ControllerFixture 'Modules/Other/Presentation/FoodDiary.Modules.Other.Presentation.csproj' '<Project Sdk="Microsoft.NET.Sdk" />'
    Write-ControllerFixture 'moved/service/api/FoodDiary.MailRelay.Presentation.csproj' '<Project Sdk="Microsoft.NET.Sdk" />'
    Write-ControllerFixture 'FoodDiary.Presentation.Api/FoodDiary.Presentation.Api.csproj' '<Project Sdk="Microsoft.NET.Sdk" />'
    Write-ControllerFixture 'Modules/Probe/Domain/FoodDiary.Modules.Probe.Domain.csproj' '<Project Sdk="Microsoft.NET.Sdk" />'
    Write-ControllerFixture 'Modules/Probe/tests/FoodDiary.Modules.Probe.Presentation.Tests.csproj' '<Project><PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup></Project>'
    foreach ($path in $expected + @('Modules/Probe/Domain/NotAnHttpController.cs','Modules/Probe/tests/TestController.cs')) {
        Write-ControllerFixture $path ($controller.Replace('class ProbeController', ('class ' + [IO.Path]::GetFileNameWithoutExtension($path))))
    }
    Write-ControllerFixture 'Modules/Probe/Domain/Entities/Item.cs' "namespace FoodDiary.Modules.Probe.Domain.Entities;`n`npublic sealed partial class Item {}"
    Write-ControllerFixture 'Modules/Probe/Domain/Entities/Item.Extensions.cs' "namespace FoodDiary.Modules.Probe.Domain.Entities;`npublic sealed partial class Item {}"
    Write-ControllerFixture 'Modules/Probe/Domain/ItemPolicy.cs' @"
public static class ItemPolicy {
    public static void Validate(int amount) {
        ArgumentOutOfRangeException.ThrowIfNegative(amount);
        ProbeDomainGuard.Positive(amount);
    }
}
"@
    Write-ControllerFixture 'Modules/Probe/Application.Abstractions/IItems.cs' @"
using FoodDiary.Modules.Probe.Domain.Entities;
public interface IItems { Task<Item?> ReadAsync(); }
public interface IItemIds { ItemId GetId(); }
"@
    Write-ControllerFixture 'Modules/Probe/Application/CreateItem.cs' @"
using FoodDiary.Modules.Other.Service.Contracts;
using FoodDiary.Modules.Other.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Other.Application.Abstractions;
// using FoodDiary.Modules.Missing.Contracts;
public class CreateItem {
    public void Observe(ILogger logger, Item item) {
        logger.LogInformation("Event {EventId} {{Email}}", item.Id);
        logger.LogWarning("Subscription {SubscriptionId} at {When:o}", item.Id, item.Timestamp);
    }
}
"@
    foreach ($number in 1..31) {
        Write-ControllerFixture "Modules/Probe/tests/Application/Item$number.cs" 'public class ItemTest { [Fact] public void Run() {} }'
    }
    Write-ControllerFixture 'Modules/Probe/tests/Application/Helper.cs' 'public class Helper {}'
    Write-ControllerFixture 'Modules/Probe/tests/IntegrationTests/Save.cs' '[Theory] public void Save() {}'
    Write-ControllerFixture 'Modules/Probe/tests/Presentation/Post.cs' '[Fact] public void Post() {}'
    Write-ControllerFixture 'Modules/Probe/AGENTS.md' 'Probe guide'
    Write-ControllerFixture 'Modules/Probe/Infrastructure/ProbeOptions.cs' 'public class ProbeOptions { public string Email { get; set; } }'
    Write-ControllerFixture 'Modules/Probe/Infrastructure/Read.cs' @'
public record Reader(SqliteTransaction Transaction, DbTransaction? CurrentTransaction) : IRequest<Result>, ITransactionalCommand;
public class Connection {
    public Func<NpgsqlConnection, NpgsqlTransaction, Result> Run { get; }
    public void Read() { Consume(value, Email); }
}
'@
    Write-ControllerFixture 'Modules/Probe/Domain/Observation.cs' @'
public record Observation(BillingMoneyObservation Transaction, FieldChange<string> ImageUrl, FieldChange<Guid> ImageAssetId, string? AccessToken = null);
'@
    Write-ControllerFixture 'Modules/Probe/Infrastructure/ItemConfiguration.cs' 'public class ItemConfiguration : IEntityTypeConfiguration<Item> {}'
    Write-ControllerFixture 'Modules/Probe/appsettings.json' '{"Probe":{"Enabled":true}}'
    foreach ($excluded in @('.artifacts', 'Modules/Probe/obj')) {
        Write-ControllerFixture "$excluded/Excluded.csproj" '<Project />'
        Write-ControllerFixture "$excluded/AGENTS.md" 'Excluded guide'
        Write-ControllerFixture "$excluded/ExcludedConfiguration.cs" 'public class ExcludedOptions : IEntityTypeConfiguration<Excluded> { public string Email { get; set; } }'
        Write-ControllerFixture "$excluded/appsettings.json" '{"Excluded":true}'
    }
    & (Join-Path $fixture '.llm-wiki/tools/Build-LlmWikiCatalog.ps1') | Out-Null
    $catalog = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/repository-catalog.json')) | ConvertFrom-Json
    if ('Excluded' -in $catalog.dotnet.projects.name -or @($catalog.knowledgeSources.agentGuides).Count -ne 1 -or
        'Modules/Probe/AGENTS.md' -notin $catalog.knowledgeSources.agentGuides) {
        throw 'Catalog exclusions must be repository-relative for projects and guides.'
    }
    $actual = @($catalog.http.controllers.path | Sort-Object)
    if ($actual.Count -ne $expected.Count -or @($expected | Where-Object { $_ -cnotin $actual }).Count) {
        throw "Controller inventory omitted a module or relocated presentation project: $($actual -join ', ')"
    }
    if (@($catalog.http.controllers | Where-Object { $_.endpoints[0].route -cne '/api/probe/item' }).Count) {
        throw 'Controller relocation changed literal endpoint routes.'
    }
    & (Join-Path $fixture '.llm-wiki/tools/Build-LlmWikiDomainDataIndex.ps1') | Out-Null
    $domain = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/domain-data-index.json')) | ConvertFrom-Json
    if (@($domain.persistenceMappings).Count -ne 1 -or $domain.persistenceMappings[0].entity -cne 'Item') {
        throw 'Expected only the source persistence mapping in a nested checkout.'
    }
    foreach ($index in @('SymbolIndex', 'SensitiveDataIndex', 'ConfigurationIndex')) {
        & (Join-Path $fixture ".llm-wiki/tools/Build-LlmWiki$index.ps1") | Out-Null
    }
    $symbols = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/csharp-symbol-index.json')) | ConvertFrom-Json
    $sensitive = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/sensitive-data-index.json')) | ConvertFrom-Json
    $config = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/configuration-index.json')) | ConvertFrom-Json
    if ('ProbeOptions' -notin $symbols.symbols.name -or 'ExcludedOptions' -in $symbols.symbols.name -or
        @($sensitive.fields | Where-Object path -eq 'Modules/Probe/Infrastructure/ProbeOptions.cs').Count -ne 1 -or
        @($config.optionTypes).Count -ne 1 -or $config.optionTypes[0].type -cne 'ProbeOptions' -or
        @($config.configurationFiles).Count -ne 1 -or $config.configurationFiles[0].path -cne 'Modules/Probe/appsettings.json') {
        throw 'Expected production symbols, fields and configuration only in a nested checkout.'
    }
    if (@($sensitive.potentialLogging).Count -ne 1 -or
        $sensitive.potentialLogging[0].path -cne 'Modules/Probe/Application/CreateItem.cs' -or
        @($sensitive.potentialLogging[0].fieldNames).Count -ne 1 -or
        $sensitive.potentialLogging[0].fieldNames[0] -cne 'SubscriptionId') {
        throw 'Structured logging must detect sensitive placeholders without a local declaration and ignore escaped braces.'
    }
    if (@($sensitive.fields).Count -ne 5 -or
        ($sensitive.fields | Where-Object name -eq 'Transaction').type -cne 'BillingMoneyObservation' -or
        ($sensitive.fields | Where-Object name -eq 'ImageUrl').type -cne 'FieldChange<string>' -or
        ($sensitive.fields | Where-Object name -eq 'ImageAssetId').type -cne 'FieldChange<Guid>' -or
        ($sensitive.fields | Where-Object name -eq 'AccessToken').category -cne 'credential') {
        throw 'Privacy inventory confused database transactions or argument lists with declarations, or lost real financial and credential fields.'
    }
    $item = @($domain.domainTypes | Where-Object name -ceq 'Item')
    if ($item.Count -ne 1 -or $item[0].line -ne 3 -or $item[0].path -cne 'Modules/Probe/Domain/Entities/Item.cs' -or
        'ItemPolicy' -notin $domain.domainTypes.name -or 'ProbeDomainGuard.Positive' -notin $domain.invariants.type -or
        'ArgumentOutOfRangeException.ThrowIfNegative' -notin $domain.invariants.type) {
        throw 'Expected the primary file for a partial entity, the static policy and its two guard calls.'
    }
    & (Join-Path $fixture '.llm-wiki/tools/Build-LlmWikiModulePages.ps1') | Out-Null
    $page = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/modules/probe.md'))
    $otherPage = [IO.File]::ReadAllText((Join-Path $fixture '.llm-wiki/generated/modules/other.md'))
    if (-not $page.Contains('DifferentlyNamedController.cs') -or $page.Contains('ProbeForeignController.cs')) {
        throw 'Module pages must follow physical controller ownership, including differently named controllers and excluding neighboring modules.'
    }
    $edge = '| Probe | `Other.Domain.Contracts` | `Modules/Probe/Application/CreateItem.cs:2` |'
    if (-not $page.Contains('Contracts referencing domain entities: 1') -or -not $page.Contains('`IItems` references `Item`') -or
        -not $page.Contains($edge) -or -not $otherPage.Contains($edge) -or
        -not $page.Contains('Other.Service.Contracts') -or -not $page.Contains('Other.Domain.Contracts') -or
        -not $page.Contains('Other.Application.Abstractions') -or -not $page.Contains('Business-module dependencies: none observed') -or
        $page.Contains('Missing.Contracts')) {
        throw 'Expected per-type entity references and cross-module contract imports with a file witness.'
    }
    if (-not $page.Contains('30 of 33') -or $page.Contains('Helper.cs') -or
        -not $page.Contains('Presentation/Post.cs') -or -not $page.Contains('IntegrationTests/Save.cs')) {
        throw 'Focused tests must exclude support code, represent available layers and label truncation.'
    }
    foreach ($name in @('repository-catalog.json', 'domain-data-index.json', 'modules/probe.md')) {
        $bytes = [IO.File]::ReadAllBytes((Join-Path $fixture ".llm-wiki/generated/$name"))
        if (13 -in $bytes -or $bytes[-1] -ne 10) { throw "Expected LF line endings in $name." }
    }
    Write-Host 'Controller inventory, domain guards, contract imports and module test selection passed.'
} finally {
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($fixture)) -ne [IO.Path]::GetFullPath($fixtureParent) -or
        -not [IO.Path]::GetFileName($fixture).StartsWith('catalog-controllers-', [StringComparison]::Ordinal)) { throw 'Unowned controller fixture.' }
    Remove-Item -LiteralPath $fixture -Recurse -Force
}
