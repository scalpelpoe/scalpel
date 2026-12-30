// Scalpel's Tailwind theme for the extension bundles. Scans this package, plus the Scalpel
// components it imports, so the sidebar and popup carry just the utilities they use.
// Importing another Scalpel component? Add it here, or its classes are missing in the build.
const scalpel = require('../../tailwind.config.js')

module.exports = {
  ...scalpel,
  content: {
    relative: true,
    files: [
      './src/**/*.{ts,tsx}',
      '../../src/renderer/src/components/{Toggle,RemoveButton}.tsx',
      '../../src/renderer/src/components/primitives/{Label,ScrubInput,SettingToggleBox}.tsx',
      '../../src/renderer/src/overlay/Notice.tsx',
      '../../src/renderer/src/shared/{InfoChip,ThemePresetGrid,Tip}.tsx',
      '../../src/renderer/src/shared/trade-results/ModLine.tsx',
    ],
  },
}
