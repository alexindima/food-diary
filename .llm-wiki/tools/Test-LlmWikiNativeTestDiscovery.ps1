[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiSourceInventory.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiNativeTestDiscovery.ps1')
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$fixture = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'native-test-discovery' -IndependentRepository
$previousSourceRoot = $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT
$env:LLM_WIKI_READ_ONLY_SOURCE_ROOT = $fixture
try {
    $root = Join-Path $fixture 'tests'
    $null = New-Item -ItemType Directory -Path $root -Force
    $patterns = @([regex]::new('\b(?:BillingHandler|ExecuteAsync)\b', [Text.RegularExpressions.RegexOptions]::IgnoreCase))
    $declared = @([regex]::new('\bBillingHandler\b', [Text.RegularExpressions.RegexOptions]::IgnoreCase))
    $cases = @{
        'Unicode.cs' = 'BillingHandler Кириллица'
        'Member.cs' = 'ExecuteAsync'
        'Boundary.cs' = 'ExtraBillingHandler BillingHandlerSuffix ЖBillingHandlerЖ'
        'Capital.SPEC.TS' = 'billinghandler'
        'NonTest.ts' = 'BillingHandler'
        '.Hidden.cs' = 'BillingHandler'
        'Removed.cs' = 'BillingHandler'
    }
    foreach ($entry in $cases.GetEnumerator()) { [IO.File]::WriteAllText((Join-Path $root $entry.Key), $entry.Value) }
    # Unix derives Hidden from a leading dot; Windows requires the attribute.
    $hidden = Join-Path $root '.Hidden.cs'
    [IO.File]::SetAttributes($hidden, [IO.FileAttributes]::Hidden)
    foreach ($excluded in @('bin','obj','.artifacts','node_modules','.hidden')) {
        $directory = Join-Path $root $excluded
        $null = New-Item -ItemType Directory -Path $directory -Force
        [IO.File]::WriteAllText((Join-Path $directory 'Ignored.cs'), 'BillingHandler')
        if ($excluded -eq '.hidden') { [IO.File]::SetAttributes($directory, [IO.FileAttributes]::Hidden) }
    }
    $scanner = Get-LlmWikiNativeTestScanner -RepositoryRoot $fixture
    if ($null -eq $scanner) { Write-Host 'Native scanner unavailable; legacy scanner remains active.'; return }
    $scan = $scanner::Scan($fixture, [string[]]@('tests'), [regex[]]$patterns, [regex[]]$declared)
    $expected = @(Get-LlmWikiSourceFiles -RepositoryRoot $root -Filter '*' -ExcludedDirectory @('bin','obj','.artifacts','node_modules') -ExcludeSystem | Where-Object {
        ($_.Extension -eq '.cs' -or $_.Name -match '\.(spec|test)\.ts$') -and $patterns[0].IsMatch([IO.File]::ReadAllText($_.FullName))
    } | ForEach-Object { $_.FullName.Substring($fixture.Length + 1).Replace('\','/') } | Sort-Object)
    if (($expected -join '|') -cne (($scan.Direct | Sort-Object) -join '|') -or $scan.Declared.Count -ne 3 -or $scan.Contents.Count -ne 5) {
        throw "Native scanner changed legacy boundaries, casing, Unicode, file filters or hidden/build exclusion. Expected direct: $($expected -join ', '); actual: $($scan.Direct -join ', '); declared: $($scan.Declared.Count) (expected 3); contents: $($scan.Contents.Count) (expected 5)."
    }
    $symbolRoot = Join-Path $fixture 'symbol-tests'
    $contracts = Join-Path $fixture 'contracts'
    $null = New-Item -ItemType Directory -Path $contracts
    $sources = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    $sources['Handler.cs'] = 'using Shop.Cart; class ExampleHandler : ICommandHandler<CheckoutCommand, int> { }'
    $sources['Controller.cs'] = '[Route("api/v{version:apiVersion}/cart")] class CartController { [HttpPut("items")] void Update() {} }'
    $examples = @{
        'Writes.cs' = '[Fact, WriteGuarantee("Shop.Cart.CheckoutCommand")] void Run() {}'
        'Route.cs' = '[RequiresDockerTheory] void Run() => client.PutAsJsonAsync("/api/v1/cart/items?key=1", body);'
        'Other.cs' = '[Fact, WriteGuarantee("Shop.Orders.CheckoutCommand")] void Run() => client.PostAsync("/api/v1/cart/items", body);'
        'Child.cs' = '[Fact] void Run() => client.PutAsync("/api/v1/cart/items/history", body);'
        'String.cs' = '[Fact] void Run() { string route = "/api/v1/cart/items"; /* WriteGuarantee("Shop.Cart.CheckoutCommand") */ }'
    }
    foreach ($example in $examples.GetEnumerator()) {
        [IO.File]::WriteAllText((Join-Path $contracts $example.Key), "class Cases { $($example.Value) }")
    }
    $inventory = $scanner::Scan($fixture, [string[]]@('contracts'), [regex[]]$patterns, [regex[]]$declared)
    $linked = $scanner::FocusedTests($fixture, $sources, $inventory)
    if (($linked -join '|') -cne 'contracts/Writes.cs|contracts/Route.cs') {
        throw "Only qualified command markers and matching HTTP calls should link. Got: $($linked -join ', ')"
    }
    $members = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    $members['CartMappings.cs'] = 'namespace Shop.Cart; public static class CartMappings { public static int ExecuteAsync(this int input) => input; }'
    foreach ($example in @(
        @('Local', 'using Shop.Cart; class CartMappingsTests { void Run() => input.ExecuteAsync(); }'),
        @('Foreign', 'using Other.Cart; class CartMappingsTests { void Run() => input.ExecuteAsync(); }'),
        @('NoCall', 'using Shop.Cart; class CartMappingsTests { void ExecuteAsync() {} }')
    )) {
        $exampleDirectory = Join-Path $contracts $example[0]
        $null = New-Item -ItemType Directory -Path $exampleDirectory
        [IO.File]::WriteAllText((Join-Path $exampleDirectory 'CartMappingsTests.cs'), $example[1])
    }
    $inventory = $scanner::Scan($fixture, [string[]]@('contracts'), [regex[]]$patterns, [regex[]]$declared)
    $links = $scanner::FocusedTests($fixture, $members, $inventory)
    if (($links -join '|') -cne 'contracts/Local/CartMappingsTests.cs') {
        throw "A named companion must import the correct namespace and call a selected member. Got: $($links -join ', ')"
    }
    $null = New-Item -ItemType Directory -Path $symbolRoot
    [IO.File]::WriteAllText((Join-Path $symbolRoot 'Fixture.cs'), 'class Case { string path = @"src/BillingHandler.cs"; /* ExecuteAsync */ string raw = """BillingHandler"""; }')
    [IO.File]::WriteAllText((Join-Path $symbolRoot 'Code.cs'), 'class Case { string name = $"{nameof(BillingHandler)}"; }')
    [IO.File]::WriteAllText((Join-Path $symbolRoot 'Member.cs'), 'class Case { void Run() => service.ExecuteAsync("BillingHandler"); }')
    $pending = $scanner::ScanAsync($fixture, [string[]]@('symbol-tests'), [regex[]]$patterns, [regex[]]$declared)
    $identifiers = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $null = $identifiers.Add('BillingHandler')
    $consumer = $scanner::HasIdentifier('class Consumer { BillingHandler handler; }', $identifiers)
    $symbols = $pending.GetAwaiter().GetResult()
    $serial = $scanner::Scan($fixture, [string[]]@('symbol-tests'), [regex[]]$patterns, [regex[]]$declared)
    if (-not $consumer -or ($serial.Direct -join '|') -cne ($symbols.Direct -join '|') -or
        ($serial.Declared -join '|') -cne ($symbols.Declared -join '|') -or $serial.Contents.Count -ne $symbols.Contents.Count) {
        throw 'Concurrent discovery changed consumer evidence, ordering or the behavioral scan inventory.'
    }
    foreach ($file in $serial.Contents.Keys) {
        if ($serial.Contents[$file] -cne $symbols.Contents[$file]) { throw 'Concurrent discovery lost source content.' }
    }
    if (($symbols.Declared -join ',') -ne 'symbol-tests/Code.cs' -or ($symbols.Direct | Sort-Object) -join ',' -ne 'symbol-tests/Code.cs,symbol-tests/Member.cs') {
        throw "Only identifiers in C# code count as direct references. Got $($symbols.Declared -join ',')."
    }
    $membersOnly = $scanner::Scan($fixture, [string[]]@('tests'), [regex[]]$patterns, [regex[]]@($null))
    $empty = $scanner::Scan($fixture, [string[]]@('tests'), $null, $null)
    if (($membersOnly.Direct -join '|') -cne ($scan.Direct -join '|') -or $membersOnly.Declared.Count -ne 0 -or $empty.Direct.Count -ne 0) {
        throw 'Null/empty declaration patterns changed method-only evidence or crashed native matching.'
    }
    $changed = Join-Path $root 'Member.cs'
    $timestamp = [IO.File]::GetLastWriteTimeUtc($changed)
    [IO.File]::WriteAllText($changed, 'NothingAsync')
    [IO.File]::SetLastWriteTimeUtc($changed, $timestamp)
    [IO.File]::Delete((Join-Path $root 'Removed.cs'))
    [IO.File]::WriteAllText((Join-Path $root 'Untracked.cs'), 'ExecuteAsync')
    $fresh = $scanner::ScanAsync($fixture, [string[]]@('tests'), [regex[]]$patterns, [regex[]]$declared).GetAwaiter().GetResult()
    if ($fresh.Direct -contains 'tests/Member.cs' -or $fresh.Direct -contains 'tests/Removed.cs' -or $fresh.Direct -notcontains 'tests/Untracked.cs') {
        throw 'Scanner missed an untracked addition, deletion or same-size/same-time source edit.'
    }
    $helper = (Join-Path $PSScriptRoot 'LlmWikiNativeTestDiscovery.ps1').Replace("'", "''")
    $probe = Join-Path $fixture 'probe.ps1'
    [IO.File]::WriteAllText($probe, @"
param([string]`$Root)
`$ErrorActionPreference = 'Stop'
. '$helper'
`$scanner = Get-LlmWikiNativeTestScanner -RepositoryRoot `$Root -Verbose
`$scan = `$scanner::Scan(`$Root, [string[]]@('tests'), [regex[]]@([regex]::new('\bBillingHandler\b', 'IgnoreCase')), [regex[]]@())
if (`$scan.Direct.Count -ne 2) { throw 'Fresh-process scanner lost declaration matches.' }
"@)
    $shell = (Get-Process -Id $PID).Path
    & $shell -NoProfile -File $probe -Root $fixture
    if ($LASTEXITCODE -ne 0) { throw 'Compiled scanner cache could not be reused in a fresh process.' }
    $dll = @(Get-ChildItem -LiteralPath (Join-Path $fixture '.artifacts/llm-wiki/native-tools') -Filter '*.dll' -File)[0]
    [IO.File]::WriteAllText($dll.FullName, 'corrupt derived assembly')
    & $shell -NoProfile -File $probe -Root $fixture
    if ($LASTEXITCODE -ne 0) { throw 'Corrupt compiled scanner was not rebuilt in a fresh process.' }
    [IO.File]::Delete($dll.FullName)
    [IO.File]::Delete("$($dll.FullName).json")
    $children = [Collections.Generic.List[Diagnostics.Process]]::new()
    try {
        foreach ($index in 1..3) {
            $start = [Diagnostics.ProcessStartInfo]::new($shell)
            $start.UseShellExecute = $false
            $start.RedirectStandardOutput = $true
            $start.RedirectStandardError = $true
            foreach ($argument in @('-NoProfile','-File',$probe,'-Root',$fixture)) { $start.ArgumentList.Add($argument) }
            $child = [Diagnostics.Process]::Start($start)
            $children.Add($child)
        }
        foreach ($child in $children) {
            $stdout = $child.StandardOutput.ReadToEndAsync()
            $stderr = $child.StandardError.ReadToEndAsync()
            if (-not $child.WaitForExit(30000)) { throw 'Concurrent native compilation fixture timed out.' }
            if ($child.ExitCode -ne 0) { throw "Concurrent scanner publication failed: $($stdout.GetAwaiter().GetResult()) $($stderr.GetAwaiter().GetResult())" }
        }
        $published = & $shell -NoProfile -File $probe -Root $fixture
        if ($LASTEXITCODE -ne 0) { throw 'Concurrent compilation left an unreadable derived assembly.' }
        if (($published -join "`n") -notmatch 'compiled assembly cache hit') { throw 'Concurrent publication did not leave a complete reusable assembly and receipt.' }
    } finally {
        foreach ($child in $children) { if (-not $child.HasExited) { $child.Kill($true); $child.WaitForExit() }; $child.Dispose() }
    }
    Write-Host 'Native test discovery passed: full legacy parity, Unicode boundaries, exclusions, fresh edits/additions/deletions, fresh-process compiled reuse and corruption recovery.'
} finally {
    $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT = $previousSourceRoot
    $parent = [IO.Path]::GetFullPath((Get-LlmWikiSmokeSandboxRoot -RepositoryRoot $repositoryRoot -IndependentRepository)).TrimEnd('\','/')
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($fixture)) -cne $parent -or [IO.Path]::GetFileName($fixture) -notmatch '^native-test-discovery-[a-f0-9]{32}$') { throw 'Unowned native scanner fixture cleanup.' }
    Remove-Item -LiteralPath $fixture -Recurse -Force
}
