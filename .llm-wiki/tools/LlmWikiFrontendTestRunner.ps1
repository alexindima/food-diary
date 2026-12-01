function Get-LlmWikiFrontendBrowserCheck {
    param([string]$RepositoryRoot, [string]$Path, [object]$Package, [switch]$KnownTestExists, [switch]$AllowLiveSuite, [scriptblock]$ReadSource)
    $normalized = $Path.Replace('\', '/')
    if ($normalized -notmatch '^FoodDiary\.Web\.Client/e2e/(?<area>[^/]+)/.+\.spec\.ts$') { return $null }
    $area = $Matches['area']
    $relative = $normalized.Substring('FoodDiary.Web.Client/'.Length)
    if (-not $KnownTestExists -and -not [IO.File]::Exists((Join-Path $RepositoryRoot $normalized))) { throw "Browser test does not exist: $normalized" }
    if (-not $ReadSource) {
        $ReadSource = {
            param($sourcePath)
            $absolute = Join-Path $RepositoryRoot $sourcePath
            if ([IO.File]::Exists($absolute)) { [IO.File]::ReadAllText($absolute) }
        }
    }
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
            $specificRunner = $Package.scripts.PSObject.Properties[$specific]
            $platformRunner = $Package.scripts.PSObject.Properties['test:guidance:platform']
            # The narrower alias may prefilter titles within the requested file.
            if (-not $specificRunner -or ($specificRunner.Value -match '^playwright test --config quality/modern-web-guidance/platform\.config\.mjs --grep(?:[= ])' -and $platformRunner -and
                $platformRunner.Value -ceq 'playwright test --config quality/modern-web-guidance/platform.config.mjs')) {
                'test:guidance:platform'
            } else { $specific }
        }
        default { $null }
    }
    if (-not $script -or -not $Package.scripts.PSObject.Properties[$script]) { throw "No verified package.json Playwright runner owns '$normalized'; use its explicit browser configuration." }
    $runner = [string]$Package.scripts.PSObject.Properties[$script].Value
    $splitNetworkAudit = $area -eq 'client-smoke' -and $runner -match '(?:-c|--config) playwright\.client\.smoke\.config\.ts(?:\s|$)' -and
        (& $ReadSource $normalized) -cmatch '(?m)^\s*test\(\s*[''"][^''"\r\n]*@network-audit\b' -and
        (& $ReadSource 'FoodDiary.Web.Client/playwright.client.smoke.config.ts') -cmatch '\bgrepInvert:\s*/@network-audit/'
    $scripts = @($script)
    $missingNetworkRunner = $false
    if ($splitNetworkAudit) {
        $networkRunner = $Package.scripts.PSObject.Properties['test:e2e:client:network-audit']
        if ($networkRunner -and $networkRunner.Value -match '(?:-c|--config) playwright\.client\.network-audit\.config\.ts(?:\s|$)' -and
            (& $ReadSource 'FoodDiary.Web.Client/playwright.client.network-audit.config.ts') -cmatch '\bgrep:\s*/@network-audit/') {
            $scripts += 'test:e2e:client:network-audit'
        } else { $missingNetworkRunner = $true }
    }
    foreach ($runnerScript in $scripts) {
        $networkLane = $runnerScript -eq 'test:e2e:client:network-audit'
        $subset = $splitNetworkAudit -or $runner -match '(?:^|\s)--grep(?:-invert)?(?:[= ]|$)'
        $checkId = 'focused-playwright-' + ($relative -replace '[^A-Za-z0-9]', '-').ToLowerInvariant()
        [pscustomobject]@{
            id = $checkId + $(if ($networkLane) { '-network-audit' })
            command = "cd FoodDiary.Web.Client && npm run $runnerScript -- $relative"
            source = 'focused-browser-test'; priority = 'required'
            reason = $(if ($networkLane) { 'tagged-network-audit-scenarios' } elseif ($splitNetworkAudit) { 'smoke-excludes-tagged-network-audit' } elseif ($subset) { 'browser-runner-filters-titles' } else { 'explicit-playwright-scenario' })
            browserGranularity = $(if ($subset) { 'spec-subset' } else { 'spec' })
            browserWarning = $(if ($missingNetworkRunner) { 'The smoke runner excludes network-audit tests and the selected revision has no verified network-audit runner.' })
            commandEvidence = "FoodDiary.Web.Client/package.json:$runnerScript; $normalized"
        }
    }
}
