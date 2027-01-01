import { useEffect } from 'react'

// Module scope because the overlay remounts the panel on every data push, so
// the card would fold up after each edit.
let openFor: string | null = null

/** Keeps the empty stack size card open across edits, until another item comes up. */
export function useStackCardOpen(baseType: string): { startOpen: boolean; setOpen: (open: boolean) => void } {
  useEffect(() => {
    if (openFor !== baseType) openFor = null
  }, [baseType])

  return {
    startOpen: openFor === baseType,
    setOpen: (open) => {
      openFor = open ? baseType : null
    },
  }
}
