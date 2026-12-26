# Embedded in the main bundle. All input paths are passed as data.
$ErrorActionPreference = 'Stop'
$exe = $env:SCALPEL_EXE
$root = [IO.Path]::GetDirectoryName($exe)
$data = $env:SCALPEL_DATA
$package = $env:SCALPEL_PACKAGE
$parent = Get-Process -Id $env:SCALPEL_PARENT -ErrorAction SilentlyContinue
if ($parent -and !$parent.WaitForExit(60000)) { exit 1 }

function Test-ScalpelPackage($dir) {
  return [IO.File]::Exists([IO.Path]::Combine($dir, 'Scalpel.exe')) -and
    [IO.File]::Exists([IO.Path]::Combine($dir, 'resources', 'app.asar')) -and
    [IO.Directory]::Exists([IO.Path]::Combine($dir, 'resources', 'app.asar.unpacked'))
}

# Start-Process interprets brackets in the working directory as wildcards.
function Start-ScalpelProcess($path, $arguments = '') {
  $info = [Diagnostics.ProcessStartInfo]::new($path, $arguments)
  $info.WorkingDirectory = [IO.Path]::GetDirectoryName($path)
  $info.UseShellExecute = $false
  return [Diagnostics.Process]::Start($info)
}

try {
  # Recheck the file after the user clicks Restart. Hold it read-only until applied.
  $stream = [IO.File]::OpenRead($package)
  $digest = [Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash($stream))
  if ($digest -cne $env:SCALPEL_HASH) { throw 'Package changed after download' }
  if (!(Test-ScalpelPackage $root)) { throw 'Unrecognized Scalpel folder' }

  # electron-builder derives this key from the unchanged com.filterscalpel.app ID.
  $registered = [Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\Software\a99093c7-04bb-58f2-a4f0-7b025320002d', 'InstallLocation', '')
  if ([IO.Path]::GetFileName($package) -eq 'Scalpel-Setup.exe') {
    if ($registered -ne $root) { throw 'Setup location does not match the running app' }
    $setup = Start-ScalpelProcess $package '/S --updated /currentuser'
    $setup.WaitForExit()
    if ($setup.ExitCode -ne 0 -or !(Test-ScalpelPackage $root)) { throw 'Setup failed' }
  } else {
    # Never rename a shared folder (e.g. Downloads) or the profile directory.
    if ($registered -eq $root -or $data.StartsWith($root + '\', 'OrdinalIgnoreCase') -or
        $root -eq $data -or [IO.Path]::GetPathRoot($root) -eq $root -or
        ([IO.File]::GetAttributes($root) -band [IO.FileAttributes]::ReparsePoint)) {
      throw 'Not a dedicated portable folder'
    }
    foreach ($entry in [IO.Directory]::EnumerateFileSystemEntries($root)) {
      if ([IO.Path]::GetFileName($entry) -notmatch '^(Scalpel\.exe|resources|locales|LICENSE\.electron\.txt|LICENSES\.chromium\.html|icudtl\.dat|vk_swiftshader_icd\.json|install-manifest\.json|[\w.-]+\.(dll|pak|bin))$') {
        throw 'Portable folder contains other files'
      }
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $suffix = [Guid]::NewGuid().ToString('N')
    $next = "$root.new-$suffix"
    $backup = "$root.previous-$suffix"
    [IO.Compression.ZipFile]::ExtractToDirectory($package, $next)
    if (!(Test-ScalpelPackage $next)) { throw 'Incomplete portable package' }
    [IO.Directory]::Move($root, $backup)
    try {
      [IO.Directory]::Move($next, $root)
    } catch {
      [IO.Directory]::Move($backup, $root)
      throw
    }
  }
  $stream.Dispose()
  [IO.File]::Delete($package)
} catch {
  if ($stream) { $stream.Dispose() }
  [IO.File]::WriteAllText([IO.Path]::Combine($data, 'runtime-update-error.log'), $_.Exception.Message)
}
# The relaunched app verifies its actual version before acknowledging success.
if (Test-ScalpelPackage $root) {
  try {
    $null = Start-ScalpelProcess $exe
    exit 0
  } catch {
    [IO.File]::WriteAllText([IO.Path]::Combine($data, 'runtime-update-error.log'), $_.Exception.Message)
  }
}
Start-Process -FilePath ('https://github.com/scalpelpoe/scalpel/releases/tag/v' + $env:SCALPEL_VERSION)
