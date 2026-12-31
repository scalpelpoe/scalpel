/** Lowercase, accent-free words. The dotless i is folded by hand because it has
 *  no decomposition, and a Turkish keyboard types it for every plain "i". */
export function toWords(text: string): string[] {
  return (
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/ı/g, 'i')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}
