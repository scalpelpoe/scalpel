const { execFileSync } = require('node:child_process')
const path = require('node:path')

exports.default = async function afterPack(context) {
  const isMac = context.electronPlatformName === 'darwin'
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)

  // Without a Developer ID, packing leaves Electron's own signature on a changed
  // bundle, which macOS reports as "damaged". An ad-hoc signature is valid, so a
  // downloaded copy can be opened through Privacy & Security.
  if (isMac) execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
}
