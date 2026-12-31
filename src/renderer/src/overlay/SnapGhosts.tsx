interface SnapGhostsProps {
  leftMountX: number
  rightMountX: number
  leftWidth: number
  rightWidth: number
  panelTop: number
  panelHeight: number
  snapTarget: 'left' | 'right' | null
}

export function SnapGhosts({
  leftMountX,
  rightMountX,
  leftWidth,
  rightWidth,
  panelTop,
  panelHeight,
  snapTarget,
}: SnapGhostsProps): JSX.Element {
  return (
    <>
      <div
        className="absolute pointer-events-none transition-opacity duration-150 ease-linear border-2 border-dashed border-white/35 bg-white/20"
        style={{
          top: panelTop,
          left: leftMountX,
          width: leftWidth,
          height: panelHeight,
          borderRadius: '0 10px 10px 0',
          opacity: snapTarget === 'left' ? 1 : 0,
        }}
      />
      <div
        className="absolute pointer-events-none transition-opacity duration-150 ease-linear border-2 border-dashed border-white/35 bg-white/20"
        style={{
          top: panelTop,
          left: rightMountX,
          width: rightWidth,
          height: panelHeight,
          borderRadius: '10px 0 0 10px',
          opacity: snapTarget === 'right' ? 1 : 0,
        }}
      />
    </>
  )
}
