[CmdletBinding()]
param(
    [string]$BaseRef = 'HEAD',
    [string]$SnapshotPath = 'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/openapi-full-contract.json',
    [string]$PayloadSnapshotPath = 'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/payload-contract-snapshots.json',
    [string]$BaseSnapshotContent,
    [string]$CurrentSnapshotContent,
    [string]$BasePayloadSnapshotContent,
    [string]$CurrentPayloadSnapshotContent,
    [string]$BaseHttpDtoContent,
    [string]$CurrentHttpDtoContent,
    [string]$HttpDtoPath = 'SyntheticHttpModel.cs',
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text',
    [switch]$FailOnBreaking
)

$ErrorActionPreference = 'Stop'
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
$absoluteSnapshotPath = Join-Path $repositoryRoot $SnapshotPath
$absolutePayloadSnapshotPath = Join-Path $repositoryRoot $PayloadSnapshotPath
. (Join-Path $PSScriptRoot 'LlmWikiApiAcceptance.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')

function Get-Properties {
    param($Object)
    if ($null -eq $Object) { return @() }
    return @($Object.PSObject.Properties)
}
function Get-NamedProperty {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return }
    $property = $Object.PSObject.Properties[$Name]
    # Emit nothing for absence; a present JSON null still has a property object.
    if ($null -ne $property) { $property }
}
function Get-PropertyValue {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    $property.Value
}

function Add-Change {
    param(
        [System.Collections.Generic.List[object]]$List,
        [string]$Severity,
        [string]$Kind,
        [string]$Location,
        [string]$Description,
        [ValidateSet('structural', 'behavioral')]
        [string]$Dimension = 'structural'
    )
    $List.Add([pscustomobject]@{
        severity = $Severity
        kind = $Kind
        location = $Location
        description = $Description
        dimension = $Dimension
    })
}

function Convert-CompactSchemaShape {
    param($Source)

    $shape = [ordered]@{}
    $scalarMappings = [ordered]@{
        Type = 'type'
        Format = 'format'
        Reference = '$ref'
        Nullable = 'nullable'
        Default = 'default'
        MinLength = 'minLength'
        MaxLength = 'maxLength'
        Minimum = 'minimum'
        Maximum = 'maximum'
        MinItems = 'minItems'
        MaxItems = 'maxItems'
        Pattern = 'pattern'
        Enum = 'enum'
    }
    foreach ($mapping in $scalarMappings.GetEnumerator()) {
        $value = Get-PropertyValue $Source $mapping.Key
        if ($null -ne $value -and -not ($value -is [string] -and [string]::IsNullOrWhiteSpace($value))) {
            $shape[$mapping.Value] = $value
        }
    }

    $itemType = Get-PropertyValue $Source 'ItemType'
    $itemFormat = Get-PropertyValue $Source 'ItemFormat'
    $itemReference = Get-PropertyValue $Source 'ItemReference'
    if ($null -ne $itemType -or $null -ne $itemFormat -or $null -ne $itemReference) {
        $shape['items'] = [ordered]@{}
        if ($null -ne $itemType) { $shape['items']['type'] = $itemType }
        if ($null -ne $itemFormat) { $shape['items']['format'] = $itemFormat }
        if ($null -ne $itemReference) { $shape['items']['$ref'] = $itemReference }
    }

    $additionalType = Get-PropertyValue $Source 'AdditionalPropertiesType'
    $additionalReference = Get-PropertyValue $Source 'AdditionalPropertiesReference'
    if ($null -ne $additionalType -or $null -ne $additionalReference) {
        $shape['additionalProperties'] = [ordered]@{}
        if ($null -ne $additionalType) { $shape['additionalProperties']['type'] = $additionalType }
        if ($null -ne $additionalReference) { $shape['additionalProperties']['$ref'] = $additionalReference }
    }

    return $shape
}

function ConvertTo-ComparableOpenApi {
    param($Snapshot)

    $snapshotEndpointsProperty = Get-NamedProperty $Snapshot 'Endpoints'
    if ($null -ne $snapshotEndpointsProperty) {
        $snapshotEndpoints = @($snapshotEndpointsProperty.Value)
        $paths = [ordered]@{}
        foreach ($endpoint in @($snapshotEndpoints)) {
            $operations = [ordered]@{}
            foreach ($operation in @($endpoint.Operations)) {
                $responses = [ordered]@{}
                foreach ($responseCode in @($operation.ResponseCodes)) {
                    $responses[[string]$responseCode] = [ordered]@{}
                }
                $successResponses = @(Get-PropertyValue $operation 'SuccessResponses')
                foreach ($successResponse in @($successResponses | Where-Object { $null -ne $_ })) {
                    $statusCode = [string]$successResponse.StatusCode
                    if (-not $responses.Contains($statusCode)) { $responses[$statusCode] = [ordered]@{} }
                    if (-not $responses[$statusCode].Contains('content')) { $responses[$statusCode]['content'] = [ordered]@{} }
                    $responses[$statusCode]['content'][[string]$successResponse.MediaType] = [ordered]@{
                        schema = Convert-CompactSchemaShape $successResponse
                    }
                    $headers = @((Get-PropertyValue $successResponse 'Headers') | Where-Object { $null -ne $_ })
                    if ($headers.Count -gt 0) {
                        $responses[$statusCode]['headers'] = [ordered]@{}
                        foreach ($header in $headers) {
                            $responses[$statusCode]['headers'][[string]$header.Name] = [ordered]@{
                                schema = Convert-CompactSchemaShape $header
                            }
                        }
                    }
                }
                $queryParameters = @(Get-PropertyValue $operation 'QueryParameters')
                $pathParameters = @(Get-PropertyValue $operation 'PathParameters')
                $headerParameters = @(Get-PropertyValue $operation 'HeaderParameters')
                $parameters = @(@($queryParameters) + @($pathParameters) + @($headerParameters) | Where-Object { $null -ne $_ } | ForEach-Object {
                    [ordered]@{
                        name = [string]$_.Name
                        in = [string]$_.Location
                        required = [bool]$_.Required
                        schema = Convert-CompactSchemaShape $_
                    }
                })
                $comparableOperation = [ordered]@{
                    parameters = $parameters
                    responses = $responses
                }
                $requestBody = Get-PropertyValue $operation 'RequestBody'
                if ($null -ne $requestBody) {
                    $requestContent = [ordered]@{}
                    $requestMediaTypes = Get-PropertyValue $requestBody 'Content'
                    foreach ($mediaType in @($requestMediaTypes | Where-Object { $null -ne $_ })) {
                        $requestContent[[string]$mediaType.MediaType] = [ordered]@{
                            schema = Convert-CompactSchemaShape $mediaType
                        }
                    }
                    $comparableOperation['requestBody'] = [ordered]@{
                        required = [bool](Get-PropertyValue $requestBody 'Required')
                        content = $requestContent
                    }
                } elseif ([bool](Get-PropertyValue $operation 'HasRequestBody')) {
                    $comparableOperation['requestBody'] = [ordered]@{ required = $false; content = [ordered]@{} }
                }
                $operations[[string]$operation.Method.ToLowerInvariant()] = $comparableOperation
            }
            $paths[[string]$endpoint.Path] = $operations
        }

        $schemas = [ordered]@{}
        $snapshotSchemas = @(Get-PropertyValue $Snapshot 'Schemas')
        foreach ($schema in @($snapshotSchemas | Where-Object { $null -ne $_ -and -not [string]::IsNullOrWhiteSpace([string]$_.Name) })) {
            $properties = [ordered]@{}
            $required = [System.Collections.Generic.List[string]]::new()
            $schemaProperties = @(Get-PropertyValue $schema 'Properties')
            foreach ($property in @($schemaProperties | Where-Object { $null -ne $_ -and -not [string]::IsNullOrWhiteSpace([string]$_.Name) })) {
                $shape = [ordered]@{}
                $propertyType = Get-PropertyValue $property 'Type'
                $propertyFormat = Get-PropertyValue $property 'Format'
                $propertyReference = Get-PropertyValue $property 'Reference'
                $propertyItemType = Get-PropertyValue $property 'ItemType'
                $propertyItemReference = Get-PropertyValue $property 'ItemReference'
                if (-not [string]::IsNullOrWhiteSpace([string]$propertyType)) { $shape['type'] = [string]$propertyType }
                if (-not [string]::IsNullOrWhiteSpace([string]$propertyFormat)) { $shape['format'] = [string]$propertyFormat }
                if (-not [string]::IsNullOrWhiteSpace([string]$propertyReference)) { $shape['$ref'] = [string]$propertyReference }
                $shape['nullable'] = [bool](Get-PropertyValue $property 'Nullable')
                if (-not [string]::IsNullOrWhiteSpace([string]$propertyItemType) -or
                    -not [string]::IsNullOrWhiteSpace([string]$propertyItemReference)) {
                    $shape['items'] = [ordered]@{}
                    if (-not [string]::IsNullOrWhiteSpace([string]$propertyItemType)) { $shape['items']['type'] = [string]$propertyItemType }
                    if (-not [string]::IsNullOrWhiteSpace([string]$propertyItemReference)) { $shape['items']['$ref'] = [string]$propertyItemReference }
                }
                $properties[[string]$property.Name] = $shape
                if ([bool](Get-PropertyValue $property 'Required')) { $required.Add([string]$property.Name) }
            }
            $schemas[[string]$schema.Name] = [ordered]@{
                type = 'object'
                properties = $properties
                required = @($required)
            }
        }

        return ([ordered]@{
            paths = $paths
            components = [ordered]@{ schemas = $schemas }
        } | ConvertTo-Json -Depth 12 | ConvertFrom-Json)
    }

    return $Snapshot
}

function Get-SchemaShapeText {
    param($Schema, [bool]$IncludeProperties = $true)

    if ($null -eq $Schema) { return '' }
    $shape = [ordered]@{}
    foreach ($name in @(
        'type', 'format', '$ref', 'nullable', 'default',
        'minLength', 'maxLength', 'minimum', 'maximum',
        'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems',
        'pattern', 'enum', 'uniqueItems', 'minProperties', 'maxProperties', 'multipleOf')) {
        $value = Get-PropertyValue $Schema $name
        if ($name -eq 'enum' -and $null -ne $value) { $value = @($value | Sort-Object -CaseSensitive -Unique) }
        if ($null -ne $value) { $shape[$name] = $value }
    }
    if ($IncludeProperties) {
        $properties = Get-PropertyValue $Schema 'properties'
        if ($null -ne $properties) {
            $shape['properties'] = [ordered]@{}
            foreach ($property in @(Get-Properties $properties | Sort-Object Name)) {
                $shape['properties'][$property.Name] = Get-SchemaShapeText $property.Value
            }
        }
        $required = Get-PropertyValue $Schema 'required'
        if ($null -ne $required) { $shape['required'] = @($required | Sort-Object -Unique) }
    }
    $items = Get-PropertyValue $Schema 'items'
    if ($null -ne $items) { $shape['items'] = Get-SchemaShapeText $items }
    $additionalProperties = Get-PropertyValue $Schema 'additionalProperties'
    if ($null -ne $additionalProperties) {
        $shape['additionalProperties'] = if ($additionalProperties -is [bool]) {
            $additionalProperties
        } else {
            Get-SchemaShapeText $additionalProperties
        }
    }
    foreach ($composition in @('allOf', 'anyOf', 'oneOf')) {
        $nodes = Get-PropertyValue $Schema $composition
        if ($null -ne $nodes) { $shape[$composition] = @($nodes | ForEach-Object { Get-SchemaShapeText $_ }) }
    }
    return ($shape | ConvertTo-Json -Depth 12 -Compress)
}

function Compare-ContentContracts {
    param(
        $BeforeContent,
        $AfterContent,
        [string]$Location,
        [string]$ContractKind,
        [System.Collections.Generic.List[object]]$Changes
    )

    foreach ($beforeMedia in Get-Properties $BeforeContent) {
        $afterMedia = Get-NamedProperty $AfterContent $beforeMedia.Name
        $mediaLocation = "${Location}::$($beforeMedia.Name)"
        if ($null -eq $afterMedia) {
            Add-Change $Changes 'breaking' "removed-$ContractKind-media-type" $mediaLocation 'Documented media type was removed.'
            continue
        }
        $beforeShape = Get-SchemaShapeText (Get-PropertyValue $beforeMedia.Value 'schema')
        $afterShape = Get-SchemaShapeText (Get-PropertyValue $afterMedia.Value 'schema')
        if ($beforeShape -ne $afterShape) {
            Add-Change $Changes 'breaking' "changed-$ContractKind-schema" $mediaLocation "Schema shape changed from '$beforeShape' to '$afterShape'."
        }
    }
    foreach ($afterMedia in Get-Properties $AfterContent) {
        if (@(Get-NamedProperty $BeforeContent $afterMedia.Name).Count -eq 0) {
            Add-Change $Changes 'additive' "added-$ContractKind-media-type" "${Location}::$($afterMedia.Name)" 'Documented media type was added.'
        }
    }
}

function Compare-HeaderContracts {
    param(
        $BeforeHeaders,
        $AfterHeaders,
        [string]$Location,
        [System.Collections.Generic.List[object]]$Changes
    )

    foreach ($beforeHeader in Get-Properties $BeforeHeaders) {
        $afterHeader = Get-NamedProperty $AfterHeaders $beforeHeader.Name
        $headerLocation = "${Location}::header.$($beforeHeader.Name)"
        if ($null -eq $afterHeader) {
            Add-Change $Changes 'breaking' 'removed-response-header' $headerLocation 'Documented response header was removed.'
            continue
        }
        $beforeShape = Get-SchemaShapeText (Get-PropertyValue $beforeHeader.Value 'schema')
        $afterShape = Get-SchemaShapeText (Get-PropertyValue $afterHeader.Value 'schema')
        if ($beforeShape -ne $afterShape) {
            Add-Change $Changes 'breaking' 'changed-response-header' $headerLocation "Header schema changed from '$beforeShape' to '$afterShape'."
        }
    }
    foreach ($afterHeader in Get-Properties $AfterHeaders) {
        if (@(Get-NamedProperty $BeforeHeaders $afterHeader.Name).Count -eq 0) {
            Add-Change $Changes 'additive' 'added-response-header' "${Location}::header.$($afterHeader.Name)" 'Documented response header was added.'
        }
    }
}

function Compare-PayloadKeySets {
    param(
        $BeforeNode,
        $AfterNode,
        [string]$Location,
        [System.Collections.Generic.List[object]]$Changes
    )

    if ($null -eq $BeforeNode -or $null -eq $AfterNode) { return }
    foreach ($beforeProperty in Get-Properties $BeforeNode) {
        $afterProperty = Get-NamedProperty $AfterNode $beforeProperty.Name
        if ($null -eq $afterProperty) { continue }
        $propertyLocation = if ([string]::IsNullOrWhiteSpace($Location)) {
            $beforeProperty.Name
        } else {
            "$Location.$($beforeProperty.Name)"
        }
        if ($beforeProperty.Name -match '(^keys$|Keys$)') {
            $beforeKeys = @($beforeProperty.Value | Where-Object { $_ -is [string] })
            $afterKeys = @($afterProperty.Value | Where-Object { $_ -is [string] })
            foreach ($key in $beforeKeys) {
                if ($key -notin $afterKeys) {
                    Add-Change $Changes 'breaking' 'removed-payload-property' "$propertyLocation.$key" 'Serialized response property was removed.'
                }
            }
            foreach ($key in $afterKeys) {
                if ($key -notin $beforeKeys) {
                    Add-Change $Changes 'additive' 'added-payload-property' "$propertyLocation.$key" 'Serialized response property was added.'
                }
            }
            continue
        }
        if ($beforeProperty.Value -is [System.Management.Automation.PSCustomObject]) {
            Compare-PayloadKeySets $beforeProperty.Value $afterProperty.Value $propertyLocation $Changes
        }
    }
}

function Test-HttpDtoOwnerMove {
    param([string]$BeforePath, [string]$CurrentPath, [string]$BeforeText, [string]$CurrentText)

    # Short records can miss Git's rename threshold when only their module changes.
    # Require the identical relative path, both exact folder-derived file-scoped
    # namespaces, and the entire remaining source to match before comparing in Roslyn.
    $before = $BeforePath.Split('/', 3)
    $current = $CurrentPath.Split('/', 3)
    if ($before[0] -cne 'Modules' -or $current[0] -cne 'Modules' -or $before[2] -cne $current[2]) { return $false }
    $beforeHeader = 'namespace FoodDiary.' + $BeforePath.Substring(0, $BeforePath.LastIndexOf('/')).Replace('/', '.') + ";`n"
    $currentHeader = 'namespace FoodDiary.' + $CurrentPath.Substring(0, $CurrentPath.LastIndexOf('/')).Replace('/', '.') + ";`n"
    return $BeforeText.StartsWith($beforeHeader, [StringComparison]::Ordinal) -and
        $CurrentText.Equals($currentHeader + $BeforeText.Substring($beforeHeader.Length), [StringComparison]::Ordinal)
}

function Get-HttpDtoProperties {
    param([string]$Content, [string]$Path)

    if ([string]::IsNullOrWhiteSpace($Content)) { return [pscustomobject]@{} }
    $project = Join-Path $PSScriptRoot 'roslyn-extractor/LlmWiki.RoslynExtractor.csproj'
    $program = Join-Path $PSScriptRoot 'roslyn-extractor/Program.cs'
    $extractorDll = Join-Path $PSScriptRoot 'roslyn-extractor/bin/Release/net11.0/LlmWiki.RoslynExtractor.dll'
    if (-not (Test-Path -LiteralPath $extractorDll -PathType Leaf) -or
        (Get-Item -LiteralPath $project).LastWriteTimeUtc -gt (Get-Item -LiteralPath $extractorDll).LastWriteTimeUtc -or
        (Get-Item -LiteralPath $program).LastWriteTimeUtc -gt (Get-Item -LiteralPath $extractorDll).LastWriteTimeUtc) {
        & dotnet build $project -c Release --nologo --verbosity quiet | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Unable to build the Roslyn HTTP DTO extractor (exit $LASTEXITCODE)." }
    }
    $inputJson = [pscustomobject]@{
        sources = @([pscustomobject]@{ id = 'source'; path = $Path; content = $Content })
    } | ConvertTo-Json -Depth 5 -Compress
    $extractorOutput = $inputJson | & dotnet $extractorDll --http-dto-stdin
    if ($LASTEXITCODE -ne 0) { throw "Roslyn HTTP DTO extraction failed for '$Path' with exit code $LASTEXITCODE." }
    $result = ($extractorOutput -join [Environment]::NewLine) | ConvertFrom-Json
    return $result.source
}

function Compare-HttpDtoContent {
    param(
        [string]$BeforeContent,
        [string]$AfterContent,
        [string]$Path,
        [System.Collections.Generic.List[object]]$Changes
    )

    $beforeRecords = Get-HttpDtoProperties $BeforeContent $Path
    $afterRecords = Get-HttpDtoProperties $AfterContent $Path
    foreach ($beforeRecord in Get-Properties $beforeRecords) {
        $afterRecord = Get-NamedProperty $afterRecords $beforeRecord.Name
        if ($null -eq $afterRecord) {
            Add-Change $Changes 'breaking' 'removed-http-dto' "${Path}::$($beforeRecord.Name)" 'Public HTTP DTO was removed.'
            continue
        }
        foreach ($beforeProperty in Get-Properties $beforeRecord.Value) {
            $afterProperty = Get-NamedProperty $afterRecord.Value $beforeProperty.Name
            $location = "${Path}::$($beforeRecord.Name).$($beforeProperty.Name)"
            if ($null -eq $afterProperty) {
                Add-Change $Changes 'breaking' 'removed-http-dto-property' $location 'Serialized HTTP DTO property was removed.'
            } elseif ($beforeProperty.Value.type -ne $afterProperty.Value.type) {
                Add-Change $Changes 'breaking' 'changed-http-dto-property' $location "HTTP DTO property type changed from '$($beforeProperty.Value.type)' to '$($afterProperty.Value.type)'."
            } elseif ($beforeProperty.Value.optional -and -not $afterProperty.Value.optional) {
                Add-Change $Changes 'breaking' 'required-http-dto-property' $location 'HTTP DTO property became required.'
            }
        }
        foreach ($afterProperty in Get-Properties $afterRecord.Value) {
            if (@(Get-NamedProperty $beforeRecord.Value $afterProperty.Name).Count -gt 0) { continue }
            $location = "${Path}::$($beforeRecord.Name).$($afterProperty.Name)"
            if ($afterProperty.Value.optional) {
                Add-Change $Changes 'additive' 'added-http-dto-property' $location 'Optional serialized HTTP DTO property was added.'
            } else {
                Add-Change $Changes 'breaking' 'added-required-http-dto-property' $location 'Required serialized HTTP DTO property was added.'
            }
        }
    }
    foreach ($afterRecord in Get-Properties $afterRecords) {
        if (@(Get-NamedProperty $beforeRecords $afterRecord.Name).Count -eq 0) {
            Add-Change $Changes 'additive' 'added-http-dto' "${Path}::$($afterRecord.Name)" 'Public HTTP DTO was added.'
        }
    }
}

if (-not $PSBoundParameters.ContainsKey('CurrentSnapshotContent') -and -not (Test-Path -LiteralPath $absoluteSnapshotPath)) {
    throw "OpenAPI snapshot not found: $SnapshotPath"
}

$currentText = if ($PSBoundParameters.ContainsKey('CurrentSnapshotContent')) {
    $CurrentSnapshotContent
} else {
    Get-Content -LiteralPath $absoluteSnapshotPath -Raw
}
$baseText = if ($PSBoundParameters.ContainsKey('BaseSnapshotContent')) {
    $BaseSnapshotContent
} else {
    $gitText = git show "${BaseRef}:$SnapshotPath" 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw "Unable to read '$SnapshotPath' from '$BaseRef'."
    }
    $gitText -join [Environment]::NewLine
}

$beforeSource = $baseText | ConvertFrom-Json
$afterSource = $currentText | ConvertFrom-Json
$beforeHasEndpoints = $null -ne (Get-NamedProperty $beforeSource 'Endpoints')
$afterHasEndpoints = $null -ne (Get-NamedProperty $afterSource 'Endpoints')
$snapshotFormat = if ($beforeHasEndpoints -or $afterHasEndpoints) {
    'endpoint-contract'
} else {
    'openapi'
}
$before = ConvertTo-ComparableOpenApi $beforeSource
$after = ConvertTo-ComparableOpenApi $afterSource
$changes = [System.Collections.Generic.List[object]]::new()
$httpMethods = @('get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace')

foreach ($pathProperty in Get-Properties $before.paths) {
    $path = $pathProperty.Name
    $afterPathProperty = Get-NamedProperty $after.paths $path
    if ($null -eq $afterPathProperty) {
        Add-Change $changes 'breaking' 'removed-path' $path 'Public API path was removed.'
        continue
    }
    foreach ($methodProperty in Get-Properties $pathProperty.Value) {
        if ($methodProperty.Name -notin $httpMethods) { continue }
        $method = $methodProperty.Name
        $afterMethodProperty = Get-NamedProperty $afterPathProperty.Value $method
        if ($null -eq $afterMethodProperty) {
            Add-Change $changes 'breaking' 'removed-operation' "$($method.ToUpperInvariant()) $path" 'Public API operation was removed.'
            continue
        }

        $beforeParameters = @($methodProperty.Value.parameters)
        $afterParameters = @($afterMethodProperty.Value.parameters)
        foreach ($afterParameter in $afterParameters) {
            $beforeParameter = @($beforeParameters | Where-Object {
                $_.name -eq $afterParameter.name -and $_.in -eq $afterParameter.in
            } | Select-Object -First 1)
            $location = "$($method.ToUpperInvariant()) ${path}::$($afterParameter.in).$($afterParameter.name)"
            if ($beforeParameter.Count -eq 0) {
                if ($afterParameter.required) {
                    Add-Change $changes 'breaking' 'added-required-parameter' $location 'Required parameter was added.'
                } else {
                    Add-Change $changes 'additive' 'added-optional-parameter' $location 'Optional parameter was added.'
                }
                continue
            }
            $beforeParameter = $beforeParameter[0]
            if (-not $beforeParameter.required -and $afterParameter.required) {
                Add-Change $changes 'breaking' 'required-parameter' $location 'Parameter became required.'
            }
            $beforeShape = Get-SchemaShapeText $beforeParameter.schema
            $afterShape = Get-SchemaShapeText $afterParameter.schema
            if ($beforeShape -ne $afterShape) {
                $beforeBounds = $(if ($beforeShape) { $beforeShape | ConvertFrom-Json -AsHashtable } else { @{} })
                $afterBounds = $(if ($afterShape) { $afterShape | ConvertFrom-Json -AsHashtable } else { @{} })
                $onlyWidenedBounds = $beforeBounds['type'] -in @('integer', 'number')
                foreach ($bound in @('minimum', 'maximum')) {
                    if ($afterBounds.ContainsKey($bound) -and (
                        -not $beforeBounds.ContainsKey($bound) -or
                        ($bound -eq 'minimum' -and $afterBounds[$bound] -gt $beforeBounds[$bound]) -or
                        ($bound -eq 'maximum' -and $afterBounds[$bound] -lt $beforeBounds[$bound]))) {
                        $onlyWidenedBounds = $false
                    }
                    $beforeBounds.Remove($bound)
                    $afterBounds.Remove($bound)
                }
                $onlyWidenedBounds = $onlyWidenedBounds -and
                    (($beforeBounds | ConvertTo-Json -Depth 30 -Compress) -eq ($afterBounds | ConvertTo-Json -Depth 30 -Compress))
                if ($onlyWidenedBounds) {
                    Add-Change $changes 'additive' 'widened-parameter-range' $location 'Numeric parameter accepts a wider range without changing its other constraints.'
                } else {
                    Add-Change $changes 'breaking' 'changed-parameter' $location "Parameter shape changed from '$beforeShape' to '$afterShape'."
                }
            }
        }
        foreach ($beforeParameter in $beforeParameters) {
            $stillPresent = @($afterParameters | Where-Object {
                $_.name -eq $beforeParameter.name -and $_.in -eq $beforeParameter.in
            }).Count -gt 0
            if (-not $stillPresent) {
                $location = "$($method.ToUpperInvariant()) ${path}::$($beforeParameter.in).$($beforeParameter.name)"
                Add-Change $changes 'breaking' 'removed-parameter' $location 'Public API parameter was removed.'
            }
        }

        $beforeRequestBody = Get-PropertyValue $methodProperty.Value 'requestBody'
        $afterRequestBody = Get-PropertyValue $afterMethodProperty.Value 'requestBody'
        $operationLocation = "$($method.ToUpperInvariant()) $path"
        if ($null -ne $beforeRequestBody -and $null -eq $afterRequestBody) {
            Add-Change $changes 'breaking' 'removed-request-body' $operationLocation 'Documented request body was removed.'
        } elseif ($null -eq $beforeRequestBody -and $null -ne $afterRequestBody) {
            if ([bool](Get-PropertyValue $afterRequestBody 'required')) {
                Add-Change $changes 'breaking' 'added-required-request-body' $operationLocation 'A required request body was added.'
            } else {
                Add-Change $changes 'additive' 'added-optional-request-body' $operationLocation 'An optional request body was added.'
            }
        } elseif ($null -ne $beforeRequestBody -and $null -ne $afterRequestBody) {
            if (-not [bool](Get-PropertyValue $beforeRequestBody 'required') -and
                [bool](Get-PropertyValue $afterRequestBody 'required')) {
                Add-Change $changes 'breaking' 'required-request-body' $operationLocation 'Request body became required.'
            }
            Compare-ContentContracts `
                (Get-PropertyValue $beforeRequestBody 'content') `
                (Get-PropertyValue $afterRequestBody 'content') `
                "${operationLocation}::request" `
                'request' `
                $changes
        }

        foreach ($responseProperty in Get-Properties $methodProperty.Value.responses) {
            $afterResponseProperty = Get-NamedProperty $afterMethodProperty.Value.responses $responseProperty.Name
            $stillPresent = @(
                $afterResponseProperty
            ).Count -gt 0
            if (-not $stillPresent) {
                Add-Change $changes 'breaking' 'removed-response' "$($method.ToUpperInvariant()) $path" "Documented response '$($responseProperty.Name)' was removed."
                continue
            }
            $responseLocation = "${operationLocation}::response.$($responseProperty.Name)"
            Compare-ContentContracts `
                (Get-PropertyValue $responseProperty.Value 'content') `
                (Get-PropertyValue $afterResponseProperty.Value 'content') `
                $responseLocation `
                'response' `
                $changes
            Compare-HeaderContracts `
                (Get-PropertyValue $responseProperty.Value 'headers') `
                (Get-PropertyValue $afterResponseProperty.Value 'headers') `
                $responseLocation `
                $changes
        }
        foreach ($responseProperty in Get-Properties $afterMethodProperty.Value.responses) {
            $wasPresent = @(
                Get-NamedProperty $methodProperty.Value.responses $responseProperty.Name
            ).Count -gt 0
            if (-not $wasPresent) {
                if ([string]$responseProperty.Name -eq '413') {
                    Add-Change $changes 'behavioral-restriction' 'added-request-size-restriction' "$($method.ToUpperInvariant()) $path" "Documented response '413' was added; the schema is additive, but previously accepted request sizes may now be rejected." 'behavioral'
                } else {
                    Add-Change $changes 'additive' 'added-response' "$($method.ToUpperInvariant()) $path" "Documented response '$($responseProperty.Name)' was added."
                }
            }
        }
    }
}

foreach ($pathProperty in Get-Properties $after.paths) {
    $path = $pathProperty.Name
    $existed = @(Get-NamedProperty $before.paths $path).Count -gt 0
    if (-not $existed) {
        Add-Change $changes 'additive' 'added-path' $path 'Public API path was added.'
        continue
    }
    $beforePath = (Get-NamedProperty $before.paths $path).Value
    foreach ($methodProperty in Get-Properties $pathProperty.Value) {
        if ($methodProperty.Name -notin $httpMethods) { continue }
        if (@(Get-NamedProperty $beforePath $methodProperty.Name).Count -eq 0) {
            Add-Change $changes 'additive' 'added-operation' "$($methodProperty.Name.ToUpperInvariant()) $path" 'Public API operation was added.'
        }
    }
}

$beforeSchemas = $before.components.schemas
$afterSchemas = $after.components.schemas
foreach ($schemaProperty in Get-Properties $beforeSchemas) {
    $schemaName = $schemaProperty.Name
    $afterSchemaProperty = Get-NamedProperty $afterSchemas $schemaName
    if ($null -eq $afterSchemaProperty) {
        Add-Change $changes 'breaking' 'removed-schema' $schemaName 'Public component schema was removed.'
        continue
    }
    $beforeSchema = $schemaProperty.Value
    $afterSchema = $afterSchemaProperty.Value
    if ((Get-SchemaShapeText $beforeSchema -IncludeProperties $false) -cne (Get-SchemaShapeText $afterSchema -IncludeProperties $false)) {
        Add-Change $changes 'breaking' 'changed-schema-shape' $schemaName 'Public component schema shape or restrictions changed.'
    }
    foreach ($property in Get-Properties $beforeSchema.properties) {
        $afterProperty = Get-NamedProperty $afterSchema.properties $property.Name
        if ($null -eq $afterProperty) {
            Add-Change $changes 'breaking' 'removed-schema-property' "$schemaName.$($property.Name)" 'Schema property was removed.'
            continue
        }
        $beforeShape = Get-SchemaShapeText $property.Value
        $afterShape = Get-SchemaShapeText $afterProperty.Value
        if ($beforeShape -ne $afterShape) {
            Add-Change $changes 'breaking' 'changed-schema-property' "$schemaName.$($property.Name)" "Property shape changed from '$beforeShape' to '$afterShape'."
        }
    }
    $beforeRequired = @($beforeSchema.required)
    $afterRequired = @($afterSchema.required)
    foreach ($property in Get-Properties $afterSchema.properties) {
        $existed = @(Get-NamedProperty $beforeSchema.properties $property.Name).Count -gt 0
        if (-not $existed -and $property.Name -notin $afterRequired) {
            Add-Change $changes 'additive' 'added-schema-property' "$schemaName.$($property.Name)" 'Optional schema property was added.'
        }
    }
    foreach ($requiredProperty in $afterRequired) {
        if ($requiredProperty -notin $beforeRequired) {
            Add-Change $changes 'breaking' 'added-required-property' "$schemaName.$requiredProperty" 'Schema property became required.'
        }
    }
}
foreach ($schemaProperty in Get-Properties $afterSchemas) {
    if (@(Get-NamedProperty $beforeSchemas $schemaProperty.Name).Count -eq 0) {
        Add-Change $changes 'additive' 'added-schema' $schemaProperty.Name 'Public component schema was added.'
    }
}

$comparePayloadSnapshots = (
    (-not $PSBoundParameters.ContainsKey('BaseSnapshotContent') -and -not $PSBoundParameters.ContainsKey('CurrentSnapshotContent')) -or
    $PSBoundParameters.ContainsKey('BasePayloadSnapshotContent') -or
    $PSBoundParameters.ContainsKey('CurrentPayloadSnapshotContent')
)
if ($comparePayloadSnapshots) {
    if (-not $PSBoundParameters.ContainsKey('CurrentPayloadSnapshotContent') -and -not (Test-Path -LiteralPath $absolutePayloadSnapshotPath)) {
        throw "Payload contract snapshot not found: $PayloadSnapshotPath"
    }
    $currentPayloadText = if ($PSBoundParameters.ContainsKey('CurrentPayloadSnapshotContent')) {
        $CurrentPayloadSnapshotContent
    } else {
        Get-Content -LiteralPath $absolutePayloadSnapshotPath -Raw
    }
    $basePayloadText = if ($PSBoundParameters.ContainsKey('BasePayloadSnapshotContent')) {
        $BasePayloadSnapshotContent
    } else {
        $gitPayloadText = git show "${BaseRef}:$PayloadSnapshotPath" 2>$null
        if ($LASTEXITCODE -ne 0) {
            throw "Unable to read '$PayloadSnapshotPath' from '$BaseRef'."
        }
        $gitPayloadText -join [Environment]::NewLine
    }
    Compare-PayloadKeySets `
        ($basePayloadText | ConvertFrom-Json) `
        ($currentPayloadText | ConvertFrom-Json) `
        'payload' `
        $changes
}

$httpDtoPaths = [System.Collections.Generic.List[string]]::new()
$compareHttpDtos = (
    (-not $PSBoundParameters.ContainsKey('BaseSnapshotContent') -and -not $PSBoundParameters.ContainsKey('CurrentSnapshotContent')) -or
    $PSBoundParameters.ContainsKey('BaseHttpDtoContent') -or
    $PSBoundParameters.ContainsKey('CurrentHttpDtoContent')
)
if ($compareHttpDtos) {
    if ($PSBoundParameters.ContainsKey('BaseHttpDtoContent') -or $PSBoundParameters.ContainsKey('CurrentHttpDtoContent')) {
        Compare-HttpDtoContent $BaseHttpDtoContent $CurrentHttpDtoContent $HttpDtoPath $changes
        $httpDtoPaths.Add($HttpDtoPath)
    } else {
        $changedDtoPairs = [System.Collections.Generic.List[object]]::new()
        $nameStatus = Invoke-LlmWikiGitCommand -RepositoryRoot $repositoryRoot -Arguments @(
            'diff', '--name-status', '--find-renames', '-z', '--diff-filter=ACMRD', $BaseRef, '--',
            ':(glob)FoodDiary.Presentation.Api/**/*.cs',
            ':(glob)Modules/*/Presentation/**/*.cs',
            ':(glob)Modules/*/Presentation.Contracts/**/*.cs'
        ) -FailureMessage "Unable to collect changed HTTP DTO paths from '$BaseRef'."
        # Name/status is an ordered record stream. Path-list helpers sort and dedupe,
        # which would separate statuses from their paths and collapse repeated statuses.
        $fields = @($nameStatus.StandardOutput.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries))
        for ($index = 0; $index -lt $fields.Count;) {
            $status = [string]$fields[$index++]
            $paired = $status -match '^[RC]'
            $pathCount = if ($paired) { 2 } else { 1 }
            if ($status -notmatch '^[ACMRD][0-9]*$' -or ($index + $pathCount) -gt $fields.Count) { throw 'Malformed Git name/status record for HTTP DTO discovery.' }
            $firstPath = [string]$fields[$index++]
            $secondPath = if ($paired) { [string]$fields[$index++] } else { $firstPath }
            $beforePath = if ($paired) {
                $firstPath
            } elseif ($status -eq 'A') {
                ''
            } else {
                $firstPath
            }
            $currentPath = if ($paired) {
                $secondPath
            } elseif ($status -eq 'D') {
                ''
            } else {
                $firstPath
            }
            if ($beforePath -notmatch 'Http(?:Model|Request|Response)\.cs$' -and
                $currentPath -notmatch 'Http(?:Model|Request|Response)\.cs$') {
                continue
            }
            $changedDtoPairs.Add([pscustomobject]@{
                beforePath = $beforePath
                currentPath = $currentPath
            })
        }
        $baselinePaths = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($path in @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-tree', '-r', '--name-only', $BaseRef, '--') -FailureMessage "Unable to collect HTTP DTO baseline paths from '$BaseRef'.")) {
            $null = $baselinePaths.Add($path)
        }
        $changedCurrentPaths = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($pair in $changedDtoPairs) { $null = $changedCurrentPaths.Add([string]$pair.currentPath) }
        $moduleRoot = Join-Path $repositoryRoot 'Modules'
        $presentationRoots = @(
            if (Test-Path -LiteralPath $moduleRoot -PathType Container) { Get-ChildItem -LiteralPath $moduleRoot -Directory |
                ForEach-Object {
                    $moduleDirectory = $_.FullName
                    @('Presentation', 'Presentation.Contracts') |
                        ForEach-Object { Join-Path $moduleDirectory $_ }
                }
            }
            Join-Path $repositoryRoot 'FoodDiary.Presentation.Api'
        )
        $currentDtoPaths = @(
            $presentationRoots |
                Where-Object { Test-Path -LiteralPath $_ -PathType Container } |
                ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -File -Filter '*.cs' } |
                Where-Object {
                    $_.Name -match 'Http(?:Model|Request|Response)\.cs$' -and
                    $_.FullName -notmatch '[\\/](?:bin|obj)[\\/]'
                } |
                ForEach-Object { $_.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/') } |
                Sort-Object -Unique
        )
        foreach ($path in $currentDtoPaths) {
            # Existing unchanged DTOs already belong to the baseline. Physical discovery
            # adds only new files, including unstaged or ignored rename destinations.
            if (-not $changedCurrentPaths.Contains($path) -and -not $baselinePaths.Contains($path)) {
                $changedDtoPairs.Add([pscustomobject]@{ beforePath = ''; currentPath = $path })
            }
        }

        # Git cannot identify a rename when the destination has not been staged yet
        # or when an ignored directory name (for example, a feature named Logs) hides
        # the destination in a temporary read-only snapshot.
        # Pair only exact-content delete/add candidates for untracked destinations.
        # Tracked module moves can also change the path-derived namespace alone.
        $deletedPairs = @($changedDtoPairs | Where-Object { -not $_.currentPath })
        $addedPairs = @($changedDtoPairs | Where-Object { -not $_.beforePath })
        foreach ($deletedPair in $deletedPairs) {
            $baseLines = @(git -C $repositoryRoot show "${BaseRef}:$($deletedPair.beforePath)" 2>$null)
            if ($LASTEXITCODE -ne 0) { continue }
            $baseNormalized = (($baseLines -join "`n") -replace "`r`n", "`n").TrimEnd()
            # Require one possible source and one destination, including untracked additions.
            $relativePath = $deletedPair.beforePath.Split('/', 3)[-1]
            $uniqueOwnerMove = $deletedPair.beforePath.StartsWith('Modules/', [StringComparison]::Ordinal) -and
                @($deletedPairs | Where-Object { $_.beforePath.Split('/', 3)[-1] -ceq $relativePath }).Count -eq 1 -and
                @($addedPairs | Where-Object { $_.currentPath.Split('/', 3)[-1] -ceq $relativePath }).Count -eq 1
            $matchingAdds = @($changedDtoPairs | Where-Object {
                if (-not [string]::IsNullOrWhiteSpace([string]$_.beforePath)) { return $false }
                $candidatePath = Join-Path $repositoryRoot $_.currentPath
                if (-not (Test-Path -LiteralPath $candidatePath -PathType Leaf)) { return $false }
                $candidateNormalized = ((Get-Content -LiteralPath $candidatePath -Raw) -replace "`r`n", "`n").TrimEnd()
                if ($candidateNormalized -ceq $baseNormalized) { return $true }
                return $uniqueOwnerMove -and $changedCurrentPaths.Contains($_.currentPath) -and
                    (Test-HttpDtoOwnerMove $deletedPair.beforePath $_.currentPath $baseNormalized $candidateNormalized)
            })
            if ($matchingAdds.Count -eq 1) {
                $deletedPair.currentPath = [string]$matchingAdds[0].currentPath
                [void]$changedDtoPairs.Remove($matchingAdds[0])
            }
        }
        foreach ($pair in @($changedDtoPairs | Sort-Object beforePath, currentPath -Unique)) {
            $baseDtoLines = if ([string]::IsNullOrWhiteSpace([string]$pair.beforePath)) {
                @()
            } else {
                @(git -C $repositoryRoot show "${BaseRef}:$($pair.beforePath)" 2>$null)
            }
            $baseDtoText = if ($LASTEXITCODE -eq 0) { $baseDtoLines -join [Environment]::NewLine } else { '' }
            $absoluteDtoPath = if ([string]::IsNullOrWhiteSpace([string]$pair.currentPath)) {
                $null
            } else {
                Join-Path $repositoryRoot $pair.currentPath
            }
            $currentDtoText = if ($null -ne $absoluteDtoPath -and (Test-Path -LiteralPath $absoluteDtoPath)) {
                Get-Content -LiteralPath $absoluteDtoPath -Raw
            } else {
                ''
            }
            $displayPath = if (-not [string]::IsNullOrWhiteSpace([string]$pair.currentPath)) {
                [string]$pair.currentPath
            } else {
                [string]$pair.beforePath
            }
            Compare-HttpDtoContent $baseDtoText $currentDtoText $displayPath $changes
            $httpDtoPaths.Add($displayPath)
        }
    }
}

$breakingChanges = @($changes | Where-Object severity -eq 'breaking')
$additiveChanges = @($changes | Where-Object severity -eq 'additive')
$behavioralRestrictions = @($changes | Where-Object severity -eq 'behavioral-restriction')
$acceptanceManifest = $null
$acceptanceSnapshots = @()
$baseCommit = ''
# Synthetic comparisons never inherit a repository release decision.
if (-not $PSBoundParameters.ContainsKey('BaseSnapshotContent') -and
    -not $PSBoundParameters.ContainsKey('CurrentSnapshotContent') -and
    -not $PSBoundParameters.ContainsKey('BasePayloadSnapshotContent') -and
    -not $PSBoundParameters.ContainsKey('CurrentPayloadSnapshotContent') -and
    -not $PSBoundParameters.ContainsKey('BaseHttpDtoContent') -and
    -not $PSBoundParameters.ContainsKey('CurrentHttpDtoContent')) {
    $acceptancePath = Join-Path $wikiRoot 'policies/api-compatibility-acceptance.json'
    if (Test-Path -LiteralPath $acceptancePath -PathType Leaf) {
        $acceptanceManifest = Get-Content -LiteralPath $acceptancePath -Raw | ConvertFrom-Json
        $baseCommit = [string](git -C $repositoryRoot rev-parse --verify "${BaseRef}^{commit}")
        if ($LASTEXITCODE -ne 0) { throw 'Unable to resolve the API acceptance baseline commit.' }
        $acceptanceSnapshots = @(
            [pscustomobject]@{ path = $SnapshotPath; beforeContent = $baseText; afterContent = $currentText }
            [pscustomobject]@{ path = $PayloadSnapshotPath; beforeContent = $basePayloadText; afterContent = $currentPayloadText }
        )
    }
}
$acceptance = Get-LlmWikiApiAcceptance -Manifest $acceptanceManifest -BaseCommit $baseCommit `
    -Snapshots $acceptanceSnapshots -BreakingChanges $breakingChanges
$result = [pscustomobject]@{
    baseRef = $BaseRef
    snapshotPath = $SnapshotPath
    payloadSnapshotPath = $PayloadSnapshotPath
    snapshotFormat = $snapshotFormat
    httpDtoPaths = @($httpDtoPaths)
    breakingCount = $breakingChanges.Count
    acceptedBreakingCount = @($acceptance.acceptedChanges).Count
    unacceptedBreakingCount = @($acceptance.unacceptedChanges).Count
    acceptance = $acceptance
    additiveCount = $additiveChanges.Count
    behavioralRestrictionCount = $behavioralRestrictions.Count
    breakingChanges = $breakingChanges
    additiveChanges = $additiveChanges
    behavioralRestrictions = $behavioralRestrictions
    structuralCompatibility = [pscustomobject]@{
        breakingCount = $breakingChanges.Count
        additiveCount = $additiveChanges.Count
    }
    behavioralCompatibility = [pscustomobject]@{
        restrictionCount = $behavioralRestrictions.Count
        status = $(if ($behavioralRestrictions.Count -gt 0) { 'review-required' } else { 'compatible' })
    }
    changes = @($changes)
}

if ($Format -eq 'Json') {
    $result | ConvertTo-Json -Depth 8
} else {
    Write-Host "API compatibility: $($result.breakingCount) structural breaking ($($result.acceptedBreakingCount) explicitly accepted, $($result.unacceptedBreakingCount) unaccepted), $($result.additiveCount) structural additive, $($result.behavioralRestrictionCount) behavioral restriction(s)."
    foreach ($change in $changes) {
        Write-Host " - [$($change.severity)] $($change.kind): $($change.location) - $($change.description)"
    }
}

if ($FailOnBreaking -and $result.unacceptedBreakingCount -gt 0) {
    exit 1
}
