import type { CSSProperties } from 'react'
import socketRunePoe2 from '../../assets/sockets/socket-rune-poe2.png'
import { isSkillGem } from '@shared/poe-item'
import { runeModsForClass, type SocketedRune } from '@shared/socketed-rune'
import { HoverTooltip } from '../../shared/HoverTooltip'
import { MOD_COLORS } from '../../shared/trade-results/constants'
import { getItemSize } from '../../shared/item-display'

/**
 * PoE2 rune-socket grid rendered on top of an item art tile. Consumers in
 * TradeListings (sz=12, gap=3) and ExpandedListing (sz=20, gap=5) pass in the
 * size they want. Layout matches PoE1's grid shape (column for 1-wide items or
 * a single socket, L-R-R-L zigzag for 2-wide items) so the overlay reads the
 * same across games; only the socket art and the absence of links differ.
 *
 * Skill gems are 1x2 in inventory but are forced into the 2-wide zigzag layout
 * so multi-socket gems render as a grid rather than a vertical column.
 *
 * No links, no colors: PoE2 rune sockets are the single rune orb, with the
 * socketed rune's art over it when the listing says what is in there.
 */
export function RuneSocketOverlayPoe2({
  sockets,
  hideBondedMods,
  itemClass,
  itemName,
  sz,
  gap,
}: {
  sockets: Array<{ rune?: SocketedRune }>
  hideBondedMods?: boolean
  itemClass: string
  itemName: string
  sz: number
  gap: number
}): JSX.Element | null {
  const count = sockets.length
  if (count <= 0) return null
  const is1Wide = !isSkillGem({ itemClass }) && getItemSize(itemClass, itemName)[0] <= 1

  if (is1Wide || count <= 1) {
    return (
      <>
        {sockets.map((socket, si) => (
          <div key={si} className="flex flex-col items-center">
            {si > 0 && <div style={{ height: gap }} />}
            <SocketCell rune={socket.rune} sz={sz} itemClass={itemClass} hideBondedMods={hideBondedMods} />
          </div>
        ))}
      </>
    )
  }

  const positions: Array<[number, number]> = []
  for (let row = 0; row < Math.ceil(count / 2); row++) {
    if (row % 2 === 0) {
      positions.push([0, row])
      if (positions.length < count) positions.push([1, row])
    } else {
      positions.push([1, row])
      if (positions.length < count) positions.push([0, row])
    }
  }

  const cellW = sz + gap * 2
  const cellH = sz + gap * 2
  const totalW = cellW * 2
  const totalH = cellH * Math.ceil(count / 2)

  return (
    <div className="relative overflow-visible" style={{ width: totalW, height: totalH }}>
      {positions.map(([col, row], si) => (
        <SocketCell
          key={si}
          rune={sockets[si].rune}
          sz={sz}
          itemClass={itemClass}
          hideBondedMods={hideBondedMods}
          style={{ position: 'absolute', left: col * cellW + gap, top: row * cellH + gap }}
        />
      ))}
    </div>
  )
}

// GGG draws its 62px filled-socket art over a 47px socket cell.
const RUNE_ART_SCALE = 62 / 47

function SocketCell({
  rune,
  sz,
  itemClass,
  hideBondedMods,
  style,
}: {
  rune?: SocketedRune
  sz: number
  itemClass: string
  hideBondedMods?: boolean
  style?: CSSProperties
}): JSX.Element {
  const orb = <img src={socketRunePoe2} alt="" style={{ display: 'block', width: sz, height: sz }} />
  // flex, so the inline tooltip wrapper doesn't add a baseline gap under the orb.
  const box: CSSProperties = { display: 'flex', position: 'relative', width: sz, height: sz, ...style }
  if (!rune) return <div style={box}>{orb}</div>
  const artSize = sz * RUNE_ART_SCALE
  return (
    <div style={box}>
      <HoverTooltip
        className="pointer-events-auto"
        text={<RuneTooltip rune={rune} itemClass={itemClass} hideBondedMods={hideBondedMods} />}
      >
        {orb}
        <img
          src={rune.socketedIcon ?? rune.icon}
          alt={rune.name}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: artSize,
            height: artSize,
            maxWidth: 'none',
          }}
        />
      </HoverTooltip>
    </div>
  )
}

function RuneTooltip({
  rune,
  itemClass,
  hideBondedMods,
}: {
  rune: SocketedRune
  itemClass: string
  hideBondedMods?: boolean
}): JSX.Element {
  const bonded = hideBondedMods ? [] : runeModsForClass(rune.bondedMods, itemClass)
  return (
    // max-content, or the box wraps to a sliver when the cursor is near the window edge.
    <div
      className="flex items-start gap-2 py-[2px]"
      style={{ whiteSpace: 'normal', width: 'max-content', maxWidth: 240 }}
    >
      {rune.icon && <img src={rune.icon} alt="" className="w-8 h-8 shrink-0 object-contain" />}
      <div className="min-w-0">
        <div className="font-bold">{rune.name}</div>
        <div className="font-normal" style={{ color: MOD_COLORS.rune }}>
          {runeModsForClass(rune.mods, itemClass).map((line, i) => (
            <div key={i}>{line}</div>
          ))}
          {bonded.map((line, i) => (
            <div key={`bonded-${i}`}>Bonded: {line}</div>
          ))}
        </div>
      </div>
    </div>
  )
}
