// @vitest-environment jsdom

import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { REGEX_LANGUAGES } from '@shared/data/regex/regex-language'
import { RegexLanguageSelect } from './RegexLanguageSelect'

it('offers the languages of the running game and reports the pick', () => {
  const onChange = vi.fn()
  const { rerender } = render(<RegexLanguageSelect value="en" options={REGEX_LANGUAGES[1]} onChange={onChange} />)
  const names = (): Array<string | null> =>
    within(screen.getByRole('combobox'))
      .getAllByRole('option')
      .map((option) => option.textContent)
  expect(names()).toEqual(['English', 'Русский'])
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ru' } })
  expect(onChange).toHaveBeenCalledWith('ru')
  rerender(<RegexLanguageSelect value="en" options={REGEX_LANGUAGES[2]} onChange={onChange} />)
  expect(names()).toEqual(['English', 'Русский', 'Türkçe'])
})
