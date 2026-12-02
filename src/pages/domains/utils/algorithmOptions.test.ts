import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { algorithmDescriptionKey, algorithmOptions } from './algorithmOptions'

const locale = (language: string) =>
  JSON.parse(readFileSync(path.resolve(__dirname, `../../../../public/locales/${language}/groups.json`), 'utf-8'))

describe('algorithmDescriptionKey', () => {
  it('finds the description of an algorithm in any case', () => {
    expect(algorithmDescriptionKey('random_hex')).toBe('algorithmDescriptions.randomHexadecimal')
    expect(algorithmDescriptionKey(' SHA2 ')).toBe('algorithmDescriptions.hash')
  })

  it('has no description for unknown or missing algorithms', () => {
    expect(algorithmDescriptionKey('UNKNOWN')).toBeUndefined()
    expect(algorithmDescriptionKey(undefined)).toBeUndefined()
  })
})

describe('algorithm translations', () => {
  it.each(['en', 'de'])('has a label and a description for every algorithm in %s', (language) => {
    const texts = locale(language)
    for (const option of algorithmOptions) {
      const [labelGroup, labelKey] = option.labelKey.split('.')
      const [descriptionGroup, descriptionKey] = option.descriptionKey.split('.')
      expect(texts[labelGroup][labelKey], option.labelKey).toBeTruthy()
      expect(texts[descriptionGroup][descriptionKey], option.descriptionKey).toBeTruthy()
    }
  })
})
