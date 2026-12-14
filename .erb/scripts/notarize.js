const { execFileSync } = require('child_process');
const path = require('path');
const { notarize } = require('@electron/notarize');
const { build } = require('../../package.json');

function hasValidCodeSignature(appPath) {
  try {
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

exports.default = async function notarizeMacos(context) {
  const { electronPlatformName, appOutDir } = context;
  if (electronPlatformName !== 'darwin') {
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);

  // When no Developer ID identity is available, electron-builder skips signing
  // after mutating Info.plist/executable names, leaving an invalid bundle
  // signature on Apple Silicon. Apply an ad-hoc signature so the .app runs cleanly.
  if (!hasValidCodeSignature(appPath)) {
    console.log(`Applying ad-hoc signature to ${appPath}`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], {
      stdio: 'inherit',
    });
  }

  if (process.env.CI !== 'true') {
    console.warn('Skipping notarizing step. Packaging is not running in CI');
    return;
  }

  if (
    !(
      'APPLE_ID' in process.env &&
      'APPLE_ID_PASS' in process.env &&
      'APPLE_TEAM_ID' in process.env
    )
  ) {
    console.warn(
      'Skipping notarizing step. APPLE_ID, APPLE_ID_PASS, and APPLE_TEAM_ID env variables must be set',
    );
    return;
  }

  await notarize({
    tool: 'notarytool',
    appBundleId: build.appId,
    appPath,
    appleId: process.env.APPLE_ID,
    appleIdPassword: process.env.APPLE_ID_PASS,
    teamId: process.env.APPLE_TEAM_ID,
  });
};
