import { promises as fs } from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'

/** Scalpel Stream's secrets, kept out of settings.json. Encrypted with the OS keystore
 *  (DPAPI / Keychain / libsecret) when available; on a Linux desktop without a keyring
 *  they fall back to a user-only file. The publish token can only publish to this
 *  streamer's own overlay and the character key can only read their own characters, so
 *  that fallback is acceptable. */

interface TokenFile {
  v: 1
  encrypted: boolean
  data: string
}

interface SecretFile {
  save(secret: string): Promise<void>
  load(): Promise<string | null>
  clear(): Promise<void>
}

function secretFile(name: string): SecretFile {
  const file = (): string => path.join(app.getPath('userData'), name)
  return {
    async save(secret) {
      const encrypted = await safeStorage.isAsyncEncryptionAvailable()
      const data = encrypted ? (await safeStorage.encryptStringAsync(secret)).toString('base64') : secret
      const body: TokenFile = { v: 1, encrypted, data }
      await fs.writeFile(file(), JSON.stringify(body), { encoding: 'utf8', mode: 0o600 })
    },
    async load() {
      try {
        const body = JSON.parse(await fs.readFile(file(), 'utf8')) as TokenFile
        if (body.v !== 1 || typeof body.data !== 'string') return null
        if (!body.encrypted) return body.data
        const { result } = await safeStorage.decryptStringAsync(Buffer.from(body.data, 'base64'))
        return result
      } catch {
        return null
      }
    },
    async clear() {
      await fs.rm(file(), { force: true })
    },
  }
}

const publishToken = secretFile('stream-token.json')
/** The streamer's key for the character endpoint (see sources/character-endpoint.ts). */
const characterKey = secretFile('stream-character-key.json')

export const saveStreamToken = publishToken.save
export const loadStreamToken = publishToken.load
export const clearStreamToken = publishToken.clear

export const saveCharacterKey = characterKey.save
export const loadCharacterKey = characterKey.load
export const clearCharacterKey = characterKey.clear
