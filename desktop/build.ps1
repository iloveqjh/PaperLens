$ErrorActionPreference='Stop'
$src=Join-Path $PSScriptRoot 'ui'
$fx="$env:windir\Microsoft.NET\Framework64\v4.0.30319"
$files=(Get-ChildItem -LiteralPath $src -Filter '*.cs').FullName
$refs=@("/r:$fx\WPF\PresentationFramework.dll","/r:$fx\WPF\PresentationCore.dll","/r:$fx\WPF\WindowsBase.dll","/r:$fx\System.Xaml.dll","/r:$fx\System.Web.Extensions.dll","/r:$fx\System.Security.dll")
$mode=@('/t:winexe'); $name='PaperLens.exe'
if(Test-Path "$src\Lens.ico"){$mode+="/win32icon:$src\Lens.ico"}
& "$fx\csc.exe" /nologo /platform:x64 /codepage:65001 /optimize+ "/resource:$src\Theme.xaml,Theme.xaml" @refs @mode "/out:$PSScriptRoot\$name" "/win32manifest:$src\app.manifest" @files
if ($LASTEXITCODE -ne 0){throw "compile failed"}
