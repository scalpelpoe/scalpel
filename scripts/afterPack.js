const { execFileSync } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')

exports.default = async function afterPack(context) {
  const isMac = context.electronPlatformName === 'darwin'
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const resources = isMac ? path.join(app, 'Contents', 'Resources') : path.join(context.appOutDir, 'resources')

  // Remove app-update.yml (we use our own update system, not electron-updater)
  const ymlPath = path.join(resources, 'app-update.yml')
  if (fs.existsSync(ymlPath)) {
    fs.unlinkSync(ymlPath)
    console.log('[afterPack] Removed app-update.yml')
  }

  // Without a Developer ID, packing leaves Electron's own signature on a changed
  // bundle, which macOS reports as "damaged". An ad-hoc signature is valid, so a
  // downloaded copy can be opened through Privacy & Security.
  if (isMac) execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
}
