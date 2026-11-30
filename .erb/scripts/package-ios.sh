#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
version=$(node -p "require('./release/app/package.json').version")
output="$PWD/release/build/AutoUma-v${version}-iOS-unsigned.ipa"
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT

xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath "$build/DerivedData" MARKETING_VERSION="$version" \
  CURRENT_PROJECT_VERSION="${GITHUB_RUN_NUMBER:-1}" CODE_SIGNING_ALLOWED=NO build

mkdir "$build/Payload"
app="$build/Payload/App.app"
ditto "$build/DerivedData/Build/Products/Release-iphoneos/App.app" "$app"
test -s "$app/App"
xcrun lipo "$app/App" -verify_arch arm64
test "$(/usr/libexec/PlistBuddy -c 'Print :DTPlatformName' "$app/Info.plist")" = iphoneos
test ! -e "$app/_CodeSignature"
test ! -e "$app/embedded.mobileprovision"
test -s "$app/public/index.html"
cmp master.mdb "$app/public/master.mdb"

(cd "$build" && /usr/bin/zip -qry app.ipa Payload)
mkdir -p "$(dirname "$output")"
mv "$build/app.ipa" "$output"
echo "$output"
