export type ChangelogBlock =
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string }

/**
 * A deliberately tiny line parser for CHANGELOG.md. `## x` and `### x` are headings, `- x` is a list
 * item (consecutive ones share a list), the `# ` title line and blanks are dropped, and anything else
 * is a paragraph. Output is data only: the renderer emits text nodes, never HTML (R16).
 */
export function parseChangelog(source: string): ChangelogBlock[] {
  const blocks: ChangelogBlock[] = []
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '' || /^#\s/.test(line)) continue
    const heading = /^(#{2,3})\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length === 2 ? 2 : 3, text: heading[2] })
      continue
    }
    const item = /^-\s+(.*)$/.exec(line)
    if (item) {
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'list') last.items.push(item[1])
      else blocks.push({ kind: 'list', items: [item[1]] })
      continue
    }
    blocks.push({ kind: 'paragraph', text: line })
  }
  return blocks
}
