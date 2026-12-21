import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  parseNiriOutput,
  parseNiriWindow,
  parseNiriWorkspace,
  type NiriOutput,
  type NiriWindow,
  type NiriWorkspace,
} from './policy'

const exec = promisify(execFile)

/** Ask the compositor. `niri msg -j <query>` prints the requested tree as
 *  JSON; the queries never change compositor state. */
async function niriJson(query: string[]): Promise<unknown> {
  const { stdout } = await exec('niri', ['msg', '-j', ...query], {
    timeout: 1000,
    maxBuffer: 16 * 1024 * 1024,
  })
  return JSON.parse(stdout)
}

export async function niriWindows(): Promise<NiriWindow[]> {
  const raw = await niriJson(['windows'])
  if (!Array.isArray(raw)) return []
  return raw.map(parseNiriWindow).filter((w): w is NiriWindow => w !== null)
}

export async function niriFocusedWindow(): Promise<NiriWindow | null> {
  return parseNiriWindow(await niriJson(['focused-window']))
}

export async function niriWorkspaces(): Promise<NiriWorkspace[]> {
  const raw = await niriJson(['workspaces'])
  if (!Array.isArray(raw)) return []
  return raw.map(parseNiriWorkspace).filter((w): w is NiriWorkspace => w !== null)
}

export async function niriOutputs(): Promise<NiriOutput[]> {
  const raw = await niriJson(['outputs'])
  if (!raw || typeof raw !== 'object') return []
  return Object.values(raw as Record<string, unknown>)
    .map(parseNiriOutput)
    .filter((o): o is NiriOutput => o !== null)
}
