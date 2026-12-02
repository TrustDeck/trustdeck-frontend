import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alphabetOptions } from './alphabetOptions'

const loadGroups = (language: string) =>
  JSON.parse(
    readFileSync(resolve(__dirname, `../../../../public/locales/${language}/groups.json`), 'utf-8')
  )

const lookup = (translations: Record<string, unknown>, key: string) =>
  key.split('.').reduce<unknown>(
    (node, part) => (node as Record<string, unknown> | undefined)?.[part],
    translations
  )

describe('alphabetOptions', () => {
  it.each(['en', 'de'])('has a %s label for every alphabet', (language) => {
    const translations = loadGroups(language)
    for (const option of alphabetOptions) {
      expect(typeof lookup(translations, option.labelKey), option.labelKey).toBe('string')
    }
  })
})
