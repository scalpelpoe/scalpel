import { Down } from '@icon-park/react'
import type { RegexLanguage } from '@shared/data/regex/regex-language'
import { m } from '@shared/paraglide/messages.js'
import { InfoChip } from '../../shared/InfoChip'
import { LOCALE_LABELS } from '../../shared/locale'

interface RegexLanguageSelectProps {
  value: RegexLanguage
  options: readonly RegexLanguage[]
  onChange: (lang: RegexLanguage) => void
}

/** Chip with an invisible native select on top, for the reason RegexSelect gives. */
export function RegexLanguageSelect({ value, options, onChange }: RegexLanguageSelectProps): JSX.Element {
  return (
    <InfoChip className="relative !px-[6px] focus-within:outline focus-within:outline-1 focus-within:outline-accent">
      <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{value}</span>
      <Down size={9} theme="outline" fill="currentColor" className="flex items-center opacity-50" />
      <select
        aria-label={m.regex_lang_toggle_title()}
        title={m.regex_lang_toggle_title()}
        value={value}
        onChange={(e) => onChange(e.target.value as RegexLanguage)}
        className="absolute inset-0 w-full h-full border-none cursor-pointer opacity-0"
      >
        {options.map((lang) => (
          <option key={lang} value={lang}>
            {LOCALE_LABELS[lang]}
          </option>
        ))}
      </select>
    </InfoChip>
  )
}
