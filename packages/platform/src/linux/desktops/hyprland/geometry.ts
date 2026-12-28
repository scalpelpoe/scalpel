/** Chromium's X11 SetBounds path shrinks a monitor-sized window by one pixel.
 * Let the compositor configure the mapped overlay instead. Read both windows
 * in the same callback, so a stale poll cannot move another window or workspace.
 */
/** Compositor-pixel rectangle the overlay should occupy. */
export interface HyprlandGeometryTarget {
  x: number
  y: number
  width: number
  height: number
}

export function hyprlandGeometryScript(
  overlayAddress: string,
  gameAddress: string,
  pid: number,
  // Absent means "match the game exactly", the behaviour before the shrunk
  // viewport existed. Present means the overlay only covers what it draws.
  target?: HyprlandGeometryTarget | null,
): string {
  if (
    ![overlayAddress, gameAddress].every((address) => /^0x[0-9a-f]+$/i.test(address)) ||
    overlayAddress === gameAddress ||
    !Number.isSafeInteger(pid) ||
    pid <= 0
  ) {
    throw new Error('Invalid Hyprland geometry target')
  }
  // Interpolated into Lua source, so reject anything that is not a plain integer
  // for the same reason the addresses above are pattern-checked.
  if (target) {
    const parts = [target.x, target.y, target.width, target.height]
    if (!parts.every((value) => Number.isSafeInteger(value)) || target.width <= 0 || target.height <= 0) {
      throw new Error('Invalid Hyprland geometry target')
    }
  }
  // The game is still read (and its mapped state checked) even with an explicit
  // target: a target computed against a game that has since unmapped or moved
  // workspace must not be applied.
  const desired = target
    ? `local size = { x = ${target.width}, y = ${target.height} }
local at = { x = ${target.x}, y = ${target.y} }`
    : `local size = game.size
local at = game.at`
  return `
local overlay = hl.get_window("address:${overlayAddress}")
local game = hl.get_window("address:${gameAddress}")
if not overlay or not game or not overlay.mapped or not game.mapped then return end
if overlay.pid ~= ${pid} or not overlay.title:match("^Scalpel Overlay") then return end
if not overlay.floating or overlay.workspace.id ~= game.workspace.id then return end
${desired}
if size.x <= 0 or size.y <= 0 then return end
if overlay.size.x ~= size.x or overlay.size.y ~= size.y then
  hl.dispatch(hl.dsp.window.resize({ window = "address:${overlayAddress}", x = size.x, y = size.y, relative = false }))
end
-- Resizing a floating window can move its origin. Check position afterwards.
if overlay.at.x ~= at.x or overlay.at.y ~= at.y then
  hl.dispatch(hl.dsp.window.move({ window = "address:${overlayAddress}", x = at.x, y = at.y, relative = false }))
end
`
}
