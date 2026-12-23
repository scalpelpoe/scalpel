import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { NiriOutput } from './policy'

const exec = promisify(execFile)

/** Where niri puts a window whose client asked for a position: floating, and
 *  centred on the output it was created on.
 *
 *  niri decides where a client's window goes - a client cannot place its own
 *  window - and it reports no position for a floating window either, so this
 *  is how the tracker knows where a window starts. */
export function centeredOn(output: NiriOutput, size: { width: number; height: number }): { x: number; y: number } {
  return {
    x: Math.round(output.logical.x + (output.logical.width - size.width) / 2),
    y: Math.round(output.logical.y + (output.logical.height - size.height) / 2),
  }
}

/** Move a floating window by a delta.
 *
 *  niri's action takes a signed offset rather than an absolute position, so
 *  the caller has to know where the window is. */
export async function moveFloatingWindow(id: number, dx: number, dy: number): Promise<void> {
  await exec(
    'niri',
    ['msg', 'action', 'move-floating-window', '--id', String(id), '--x', format(dx), '--y', format(dy)],
    { timeout: 1000 },
  )
}

function format(delta: number): string {
  const rounded = Math.round(delta)
  return rounded >= 0 ? `+${rounded}` : String(rounded)
}
