param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("laptop1", "laptop2", "ui")]
    [string]$Submodule,

    [Parameter(Mandatory = $true)]
    [string]$Message,

    [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $ParentRoot

if (-not (Test-Path $Submodule)) { throw "Submodule path '$Submodule' does not exist." }
$Dirty = & git status --short
if ($LASTEXITCODE -ne 0) { throw "git status failed" }
if ($Dirty) { throw "Parent working tree is dirty. Commit or set aside changes first." }

& git submodule update --init --recursive $Submodule
if ($LASTEXITCODE -ne 0) { throw "submodule initialization failed" }

Push-Location $Submodule
try {
    & git fetch origin $Branch
    if ($LASTEXITCODE -ne 0) { throw "fetch of origin/$Branch failed" }
    & git switch --detach "origin/$Branch"
    if ($LASTEXITCODE -ne 0) { throw "detached checkout of origin/$Branch failed" }
    $Commit = (& git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw "revision lookup failed" }
} finally {
    Pop-Location
}

& git add -- $Submodule
& git commit -m "$Message ($Submodule -> $Commit)"
if ($LASTEXITCODE -ne 0) { throw "parent commit failed" }
Write-Host "[+] Bumped $Submodule to $Commit from origin/$Branch" -ForegroundColor Green
