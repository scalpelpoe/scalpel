import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearStreamToken, loadStreamToken, saveStreamToken } from './token-store'

vi.mock('electron', () => ({
  app: { getPath: vi.fn() },
  safeStorage: {
    decryptStringAsync: vi.fn(),
    decryptString: vi.fn(),
    isAsyncEncryptionAvailable: vi.fn(),
    encryptStringAsync: vi.fn(),
  },
}))

const legacy = Buffer.from('old ciphertext')
const original = JSON.stringify({ v: 1, encrypted: true, data: legacy.toString('base64') })
let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scalpel-stream-'))
  file = join(dir, 'stream-token.json')
  await writeFile(file, original)
  vi.mocked(app.getPath).mockReturnValue(dir)
  vi.mocked(safeStorage.decryptStringAsync).mockRejectedValue(new Error('Different key provider'))
  vi.mocked(safeStorage.decryptString).mockReturnValue('existing token')
  vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockResolvedValue(true)
})

afterEach(async () => {
  vi.resetAllMocks()
  await rm(dir, { recursive: true, force: true })
})

it('migrates a legacy Stream token once and then reads it asynchronously', async () => {
  const updated = Buffer.from('new ciphertext')
  vi.mocked(safeStorage.encryptStringAsync).mockResolvedValue(updated)
  expect(await loadStreamToken()).toBe('existing token')
  expect(safeStorage.decryptString).toHaveBeenCalledWith(legacy)
  expect(safeStorage.encryptStringAsync).toHaveBeenCalledWith('existing token')

  vi.mocked(safeStorage.decryptStringAsync).mockResolvedValue({ result: 'existing token', shouldReEncrypt: false })
  expect(await loadStreamToken()).toBe('existing token')
  expect(safeStorage.decryptStringAsync).toHaveBeenLastCalledWith(updated)
  expect(safeStorage.decryptString).toHaveBeenCalledTimes(1)
  expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
})

it('keeps the original encrypted file and returns the token if migration is unavailable', async () => {
  vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockResolvedValueOnce(false)
  vi.mocked(safeStorage.encryptStringAsync).mockRejectedValue(new Error('Keyring locked'))
  expect(await loadStreamToken()).toBe('existing token')
  expect(await readFile(file, 'utf8')).toBe(original)
  expect(await loadStreamToken()).toBe('existing token')
  expect(await readFile(file, 'utf8')).toBe(original)
})

it('does not restore a token cleared during key rotation', async () => {
  const started = Promise.withResolvers<void>()
  const rotation = Promise.withResolvers<Buffer>()
  vi.mocked(safeStorage.decryptStringAsync).mockResolvedValue({ result: 'existing token', shouldReEncrypt: true })
  vi.mocked(safeStorage.encryptStringAsync).mockImplementation(() => {
    started.resolve()
    return rotation.promise
  })
  const load = loadStreamToken()
  await started.promise
  const clear = clearStreamToken()
  rotation.resolve(Buffer.from('new ciphertext'))
  await Promise.all([load, clear])
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('reads a pending save before attempting migration', async () => {
  const encryption = Promise.withResolvers<Buffer>()
  const updated = Buffer.from('replacement ciphertext')
  vi.mocked(safeStorage.encryptStringAsync).mockReturnValueOnce(encryption.promise)
  vi.mocked(safeStorage.decryptStringAsync).mockResolvedValue({ result: 'replacement', shouldReEncrypt: false })
  const save = saveStreamToken('replacement')
  const load = loadStreamToken()
  encryption.resolve(updated)
  await save
  expect(await load).toBe('replacement')
  expect(safeStorage.decryptStringAsync).toHaveBeenCalledWith(updated)
})

it('distinguishes a locked keyring from a missing token so enabling cannot replace the profile', async () => {
  vi.mocked(safeStorage.decryptString).mockImplementationOnce(() => {
    throw new Error('Locked')
  })
  await expect(loadStreamToken()).rejects.toThrow(/keyring/)
  expect(await readFile(file, 'utf8')).toBe(original)
  await clearStreamToken()
  expect(await loadStreamToken()).toBeNull()
})
