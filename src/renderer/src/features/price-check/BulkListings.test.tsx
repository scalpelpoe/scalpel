// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { BulkListings } from './BulkListings'

it('labels own bulk listings without a self-whisper', () => {
  const listing = {
    id: 'own',
    account: 'Dealer#1234',
    ratio: 2,
    stock: 3,
    online: true,
    pay: { amount: 2, currency: 'divine' },
    get: { amount: 1, currency: 'chaos' },
    whisper: 'test',
  }
  const { rerender } = render(<BulkListings total={1} bulkListings={[listing]} ownAccount="Dealer#1234" />)
  expect(screen.getByText('Yours')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Whisper' })).toBeNull()
  rerender(<BulkListings total={1} bulkListings={[listing]} />)
  expect(screen.getByRole('button', { name: 'Whisper' })).toBeVisible()
})
