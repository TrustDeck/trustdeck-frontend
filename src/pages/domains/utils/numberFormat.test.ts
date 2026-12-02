import { describe, expect, it } from 'vitest'
import {
  decimalSeparator,
  formatDecimal,
  formatInteger,
  integerDigits,
  isValidInteger,
  isValidProbability,
  normalizeDecimalInput
} from './numberFormat'

describe('integer fields', () => {
  it('keeps only digits', () => {
    expect(integerDigits('100.000,000a')).toBe('100000000')
    expect(integerDigits('007')).toBe('7')
    expect(integerDigits('0')).toBe('0')
    expect(integerDigits('')).toBe('')
  })

  it('groups thousands by locale', () => {
    expect(formatInteger('100000000', 'de')).toBe('100.000.000')
    expect(formatInteger(100000000, 'en')).toBe('100,000,000')
    expect(formatInteger('', 'de')).toBe('')
  })

  it('keeps precision beyond 2^53', () => {
    expect(formatInteger('9223372036854775807', 'en')).toBe(
      '9,223,372,036,854,775,807'
    )
  })

  it('validates the stored digits, not the formatted text', () => {
    expect(isValidInteger('100000000')).toBe(true)
    expect(isValidInteger(100000000)).toBe(true)
    expect(isValidInteger('')).toBe(true)
    expect(isValidInteger('9223372036854775808')).toBe(false)
    expect(isValidInteger('1.5')).toBe(false)
  })
})

describe('decimal fields', () => {
  it('knows the separator per locale', () => {
    expect(decimalSeparator('de')).toBe(',')
    expect(decimalSeparator('en')).toBe('.')
  })

  it('accepts both separators and stores a dot', () => {
    expect(normalizeDecimalInput('0,99999998')).toBe('0.99999998')
    expect(normalizeDecimalInput('0.99999998')).toBe('0.99999998')
    expect(normalizeDecimalInput('0,9.9')).toBe('0.99')
    expect(normalizeDecimalInput('0,')).toBe('0.')
    expect(normalizeDecimalInput('a0x5')).toBe('05')
  })

  it('shows the separator of the locale', () => {
    expect(formatDecimal('0.99999998', 'de')).toBe('0,99999998')
    expect(formatDecimal('0.99999998', 'en')).toBe('0.99999998')
    expect(formatDecimal(0.99999998, 'de')).toBe('0,99999998')
    expect(formatDecimal('0.', 'de')).toBe('0,')
    expect(formatDecimal('1e-7', 'en')).toBe('0.0000001')
  })

  it('accepts only probabilities strictly between 0 and 1', () => {
    expect(isValidProbability('0.99999998')).toBe(true)
    expect(isValidProbability('0,5')).toBe(true)
    expect(isValidProbability('')).toBe(true)
    expect(isValidProbability('0')).toBe(false)
    expect(isValidProbability('1')).toBe(false)
    expect(isValidProbability('1.5')).toBe(false)
    expect(isValidProbability('0.')).toBe(false)
    expect(isValidProbability('.')).toBe(false)
  })
})
