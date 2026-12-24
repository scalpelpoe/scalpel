// Ported from PoB Redux (https://github.com/juddisjudd/pob-redux), MIT; see LICENSE-pob-redux.txt.

/** Where a named piece of art sits in its sheet. */
export interface AssetRect {
  file: string
  x: number
  y: number
  w: number
  h: number
  /** Width before any downscaling. */
  ow: number
  /** Already masked to its inscribed circle. */
  round?: boolean
}

interface Lod {
  file: string
  scale: number
}

/** tree/art.<hash>.json, written by scripts/sync-tree.mjs. */
export interface AssetManifest {
  assets: Record<string, AssetRect>
  /** Icons drawn for unallocated nodes. */
  disabled: Record<string, AssetRect>
  /** Smaller copies of a sheet, keyed by its file; a rect maps into one divided by `scale`. */
  lods: Record<string, Lod[]>
}

type Img = ImageBitmap | HTMLImageElement

/** Loads sprite sheets as the camera needs them, smallest usable copy first. */
export class AssetStore {
  private slots = new Map<string, { img: Img | null; failed: boolean }>()
  private listeners = new Set<() => void>()
  private extents = new Map<string, number>()

  constructor(
    readonly manifest: AssetManifest,
    private readonly fetchArt: (file: string) => Promise<Blob>,
  ) {
    for (const section of [manifest.assets, manifest.disabled]) {
      for (const r of Object.values(section)) {
        this.extents.set(r.file, Math.max(this.extents.get(r.file) ?? 0, r.x + r.w, r.y + r.h))
      }
    }
  }

  /** Called whenever another sheet arrives; returns the unsubscribe. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  has(name: string): boolean {
    return name in this.manifest.assets
  }

  rect(name: string, disabled = false): AssetRect | undefined {
    return (disabled ? this.manifest.disabled[name] : undefined) ?? this.manifest.assets[name]
  }

  /** The smallest copy of `file` shrunk at most `fmax` times and no larger than `maxDim`; until it
   *  loads, the nearest loaded copy. */
  sheet = (file: string, fmax: number, maxDim: number): [Img, number] | null => {
    const copies = [{ file, scale: 1 }, ...(this.manifest.lods[file] ?? [])]
    const extent = this.extents.get(file) ?? 0
    const usable = copies.filter((c) => !this.slots.get(c.file)?.failed && Math.ceil(extent / c.scale) <= maxDim)
    if (usable.length === 0) return null
    const wanted = usable.filter((c) => c.scale <= fmax).pop() ?? usable[0]
    const img = this.image(wanted.file)
    if (img) return [img, wanted.scale]
    const loaded = usable
      .filter((c) => this.slots.get(c.file)?.img)
      .sort((a, b) => Math.abs(Math.log(a.scale / wanted.scale)) - Math.abs(Math.log(b.scale / wanted.scale)))[0]
    const fallback = loaded && this.slots.get(loaded.file)?.img
    return fallback ? [fallback, loaded.scale] : null
  }

  private image(file: string): Img | null {
    const known = this.slots.get(file)
    if (known) return known.img
    const slot: { img: Img | null; failed: boolean } = { img: null, failed: false }
    this.slots.set(file, slot)
    this.fetchArt(file)
      .then(decode)
      .then(
        (img) => {
          slot.img = img
        },
        () => {
          slot.failed = true
        },
      )
      .then(() => {
        for (const fn of this.listeners) fn()
      })
    return null
  }

  /** Forget failed sheets, so a reopened tab tries them again. */
  retryFailed(): void {
    for (const [file, slot] of this.slots) if (slot.failed) this.slots.delete(file)
  }
}

/** Decoded off the main thread where the browser can. */
async function decode(blob: Blob): Promise<Img> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' })
    } catch {
      // Fall through to an <img>.
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}
