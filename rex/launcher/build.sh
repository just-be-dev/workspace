#!/bin/sh
# Build and install ~/Applications/Rex Launcher.app, the small applet that macOS
# uses as the default terminal (see rex/set-default-terminal.swift). It declares
# the script types and the ssh/x-man-page URL schemes and runs them through the
# rex CLI. Idempotent: rebuilds only when the sources change. macOS only.
set -eu

src=$(cd "$(dirname "$0")" && pwd)
app="$HOME/Applications/Rex Launcher.app"
bundle_id="dev.just-be.rex-launcher"

hash=$(cat "$src/main.applescript" "$src/rex-open.sh" "$0" | shasum -a 256 | cut -c1-16)
if [ "$(/usr/libexec/PlistBuddy -c 'Print :RexLauncherSourceHash' "$app/Contents/Info.plist" 2>/dev/null)" = "$hash" ]; then
  exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
out="$tmp/Rex Launcher.app"
osacompile -o "$out" "$src/main.applescript"
cp "$src/rex-open.sh" "$out/Contents/Resources/rex-open.sh"

plist="$out/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string "$bundle_id" "$plist"
plutil -replace CFBundleName -string "Rex Launcher" "$plist"
plutil -replace LSUIElement -bool true "$plist"
plutil -replace RexLauncherSourceHash -string "$hash" "$plist"
plutil -replace CFBundleDocumentTypes -json '[{
  "CFBundleTypeName": "Terminal scripts",
  "CFBundleTypeRole": "Shell",
  "LSHandlerRank": "Default",
  "LSItemContentTypes": ["public.unix-executable", "com.apple.terminal.shell-script", "public.shell-script"]
}]' "$plist"
plutil -replace CFBundleURLTypes -json '[{
  "CFBundleURLName": "Terminal URLs",
  "CFBundleTypeRole": "Viewer",
  "CFBundleURLSchemes": ["ssh", "x-man-page"]
}]' "$plist"
# Editing Info.plist invalidates osacompile's signature; re-sign ad hoc.
codesign --force --deep --sign - "$out" >/dev/null 2>&1

mkdir -p "$HOME/Applications"
rm -rf "$app"
mv "$out" "$app"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app"
echo "installed $app"
