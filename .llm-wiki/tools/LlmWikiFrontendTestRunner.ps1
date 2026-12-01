function Get-LlmWikiFrontendBrowserCheck {
    param([string]$RepositoryRoot, [string]$Path, [object]$Package, [switch]$KnownTestExists, [switch]$AllowLiveSuite)
    $normalized = $Path.Replace('\', '/')
    if ($normalized -notmatch '^FoodDiary\.Web\.Client/e2e/(?<area>[^/]+)/.+\.spec\.ts$') { return $null }
    $area = $Matches['area']
    $relative = $normalized.Substring('FoodDiary.Web.Client/'.Length)
    if (-not $KnownTestExists -and -not [IO.File]::Exists((Join-Path $RepositoryRoot $normalized))) { throw "Browser test does not exist: $normalized" }
    # The owned runtime launcher forwards only an optional runtime argument, not a spec filter.
    $liveRunner = $Package.scripts.PSObject.Properties['test:e2e:client:live']
    if ($area -eq 'client-live' -and $AllowLiveSuite -and $null -ne $liveRunner -and
        $liveRunner.Value -ceq 'node ../scripts/ai/verify-user-journeys.mjs') {
        return [pscustomobject]@{
            id = 'browser-suite-client-live'
            command = 'cd FoodDiary.Web.Client && npm run test:e2e:client:live'
            source = 'browser-suite'; priority = 'contextual'; reason = 'opt-in-owned-live-browser-suite'
            browserGranularity = 'suite'
            commandEvidence = 'FoodDiary.Web.Client/package.json:test:e2e:client:live; scripts/ai/verify-user-journeys.mjs'
        }
    }
    $script = switch ($area) {
        'client-smoke' { 'test:e2e:client:smoke' }
        'admin-smoke' { 'test:e2e:admin:smoke' }
        'web-guidance' {
            $specific = 'test:guidance:' + ([IO.Path]::GetFileName($normalized) -replace '\.spec\.ts$', '')
            if ($Package.scripts.PSObject.Properties[$specific]) { $specific } else { 'test:guidance:platform' }
        }
        default { $null }
    }
    if (-not $script -or -not $Package.scripts.PSObject.Properties[$script]) { throw "No verified package.json Playwright runner owns '$normalized'; use its explicit browser configuration." }
    [pscustomobject]@{
        id = 'focused-playwright-' + ($relative -replace '[^A-Za-z0-9]', '-').ToLowerInvariant()
        command = "cd FoodDiary.Web.Client && npm run $script -- $relative"
        source = 'focused-browser-test'; priority = 'required'; reason = 'explicit-playwright-scenario'
        browserGranularity = 'spec'
        commandEvidence = "FoodDiary.Web.Client/package.json:$script; $normalized"
    }
}
