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
  // Loading can also write (key rotation). Order all three operations per file
  // so a migration can never write an older credential over a save or sign-out.
  let tail = Promise.resolve()
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task)
    tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  async function write(secret: string, migrating: boolean): Promise<void> {
    const encrypted = await safeStorage.isAsyncEncryptionAvailable()
    // Never downgrade an encrypted file when the keyring is unavailable.
    if (migrating && !encrypted) return
    const data = encrypted ? (await safeStorage.encryptStringAsync(secret)).toString('base64') : secret
    const body: TokenFile = { v: 1, encrypted, data }
    const tmp = `${file()}.${crypto.randomUUID()}.tmp`
    try {
      await fs.writeFile(tmp, JSON.stringify(body), { mode: 0o600 })
      await fs.rename(tmp, file())
    } finally {
      await fs.rm(tmp, { force: true })
    }
  }

  async function read(): Promise<string | null> {
    // Only a missing file means it's safe for enable() to create a profile.
    let body: TokenFile
    try {
      body = JSON.parse(await fs.readFile(file(), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw new Error('Could not read the saved Scalpel Stream credential.')
    }
    if (body?.v !== 1 || typeof body.encrypted !== 'boolean' || typeof body.data !== 'string' || !body.data) {
      throw new Error('Invalid Scalpel Stream credential file.')
    }
    if (!body.encrypted) return body.data
    const ciphertext = Buffer.from(body.data, 'base64')
    // Electron 32 could use a different key provider (notably KWallet).
    const decrypted = await safeStorage.decryptStringAsync(ciphertext).catch(() => {
      try {
        return { result: safeStorage.decryptString(ciphertext), shouldReEncrypt: true }
      } catch {
        return null
      }
    })
    if (!decrypted?.result) throw new Error('Unlock your system keyring and try Scalpel Stream again.')
    // The recovered credential is valid even if migration has to wait until the next read.
    if (decrypted.shouldReEncrypt) await write(decrypted.result, true).catch(() => {})
    return decrypted.result
  }

  return {
    save: (secret) => serial(() => write(secret, false)),
    load: () => serial(read),
    clear: () => serial(() => fs.rm(file(), { force: true })),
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
