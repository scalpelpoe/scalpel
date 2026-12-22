import { describe, expect, it } from 'vitest'
import { parseChangelog } from './changelog'

describe('parseChangelog', () => {
  it('turns ## into a heading, - lines into one list, and anything else into a paragraph', () => {
    const blocks = parseChangelog(
      [
        '# Changelog',
        '',
        '## 0.1.0',
        '',
        'Intro line.',
        '',
        '### Added',
        '- one',
        '- two',
        '',
        '### Fixed',
        '- three',
      ].join('\n'),
    )
    expect(blocks).toEqual([
      { kind: 'heading', level: 2, text: '0.1.0' },
      { kind: 'paragraph', text: 'Intro line.' },
      { kind: 'heading', level: 3, text: 'Added' },
      { kind: 'list', items: ['one', 'two'] },
      { kind: 'heading', level: 3, text: 'Fixed' },
      { kind: 'list', items: ['three'] },
    ])
  })

  it('handles CRLF and keeps markup characters as plain text', () => {
    const blocks = parseChangelog('## 1.0\r\n- <img src=x onerror=alert(1)> **bold**\r\n')
    expect(blocks).toEqual([
      { kind: 'heading', level: 2, text: '1.0' },
      { kind: 'list', items: ['<img src=x onerror=alert(1)> **bold**'] },
    ])
  })

  it('returns nothing for empty input', () => {
    expect(parseChangelog('')).toEqual([])
  })
})
