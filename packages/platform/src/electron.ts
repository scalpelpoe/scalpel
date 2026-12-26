import { ClipboardItem, clipboard, globalShortcut } from 'electron'
import type { Clipboard, GlobalShortcuts } from './types'

export const electronShortcuts: GlobalShortcuts = {
  register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
  unregister: (accelerator) => globalShortcut.unregister(accelerator),
  unregisterAll: () => globalShortcut.unregisterAll(),
  isRegistered: (accelerator) => globalShortcut.isRegistered(accelerator),
}

export const electronClipboard: Clipboard = {
  readText: () => clipboard.readText(),
  async readTextAndHTML() {
    // Both representations must come from the same clipboard read.
    const items = await clipboard.read()
    const read = async (type: 'text/plain' | 'text/html'): Promise<string> => {
      const item = items.find((entry) => entry.types.includes(type))
      return item ? (await item.getType(type)).text() : ''
    }
    return { text: await read('text/plain'), html: await read('text/html') }
  },
  writeText: (text) => clipboard.writeText(text),
  write: ({ text, html }) => clipboard.write([new ClipboardItem({ 'text/plain': text, 'text/html': html })]),
  clear: () => clipboard.clear(),
  read: () => clipboard.read(),
}
