// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useStackCardOpen } from './useStackCardOpen'

afterEach(cleanup)

function Card({ item }: { item: string }): JSX.Element {
  const { startOpen, setOpen } = useStackCardOpen(item)
  return (
    <>
      <span data-testid="state">{startOpen ? 'open' : 'closed'}</span>
      <button onClick={() => setOpen(true)}>open</button>
      <button onClick={() => setOpen(false)}>close</button>
    </>
  )
}
const state = (): string | null => screen.getByTestId('state').textContent

it('stays open when the panel remounts for the same item, and closes for another', () => {
  // Each key is one data push from the main process.
  const { rerender } = render(<Card key={1} item="Chaos Orb" />)
  expect(state()).toBe('closed')
  fireEvent.click(screen.getByText('open'))
  rerender(<Card key={2} item="Chaos Orb" />)
  expect(state()).toBe('open')

  rerender(<Card key={3} item="Divine Orb" />)
  expect(state()).toBe('closed')
  rerender(<Card key={4} item="Chaos Orb" />)
  expect(state()).toBe('closed')
})

it('stays closed once the player closes it', () => {
  const { rerender } = render(<Card key={1} item="Chaos Orb" />)
  fireEvent.click(screen.getByText('open'))
  fireEvent.click(screen.getByText('close'))
  rerender(<Card key={2} item="Chaos Orb" />)
  expect(state()).toBe('closed')
})
