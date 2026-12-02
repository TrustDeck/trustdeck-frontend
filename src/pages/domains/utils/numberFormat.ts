/**
 * Locale-aware helpers for the numeric domain fields.
 *
 * The values are always stored in a canonical form (digits only for integers,
 * a dot as decimal separator for decimals) and only formatted for display.
 */

const MAX_64BIT_INT = BigInt('9223372036854775807')

/** Returns the decimal separator of the given locale, e.g. "," for German. */
export function decimalSeparator(locale: string | undefined): string {
  const part = new Intl.NumberFormat(locale || undefined)
    .formatToParts(1.5)
    .find((p) => p.type === 'decimal')
  return part?.value ?? '.'
}

/** Keeps only the digits of an integer input, without leading zeros. */
export function integerDigits(input: string): string {
  const digits = input.replace(/\D/g, '')
  return digits.replace(/^0+(?=\d)/, '')
}

/** Formats a stored integer with the thousands separator of the locale. */
export function formatInteger(
  value: string | number | null | undefined,
  locale: string | undefined
): string {
  if (value === undefined || value === null || value === '') return ''
  const digits = integerDigits(String(value))
  if (!digits) return ''
  return BigInt(digits).toLocaleString(locale || undefined)
}

/** True for an empty value or a whole number between 0 and the 64-bit maximum. */
export function isValidInteger(value: string | number | null | undefined): boolean {
  if (value === undefined || value === null || value === '') return true
  const raw = String(value).trim()
  if (!/^\d+$/.test(raw)) return false
  return BigInt(raw) <= MAX_64BIT_INT
}

/**
 * Converts a decimal input to the canonical form with a dot as separator.
 * Both "," and "." are accepted as separator; everything after the first
 * separator that is not a digit is dropped.
 */
export function normalizeDecimalInput(input: string): string {
  const cleaned = input.replace(/[^\d.,]/g, '')
  const index = cleaned.search(/[.,]/)
  if (index === -1) return cleaned
  const integerPart = cleaned.slice(0, index)
  const fractionPart = cleaned.slice(index + 1).replace(/[.,]/g, '')
  return `${integerPart}.${fractionPart}`
}

/** Shows a stored decimal with the decimal separator of the locale. */
export function formatDecimal(
  value: string | number | null | undefined,
  locale: string | undefined
): string {
  if (value === undefined || value === null || value === '') return ''
  let canonical = String(value)
  if (typeof value === 'number' || /e/i.test(canonical)) {
    const numberValue = Number(value)
    if (!Number.isFinite(numberValue)) return canonical
    canonical = numberValue.toLocaleString('en-US', {
      useGrouping: false,
      maximumFractionDigits: 20
    })
  }
  return canonical.replace('.', decimalSeparator(locale))
}

/** True for an empty value or a number strictly between 0 and 1. */
export function isValidProbability(value: string | number | null | undefined): boolean {
  if (value === undefined || value === null || value === '') return true
  const raw = String(value).trim()
  if (!/^\d*[.,]?\d*$/.test(raw) || !/\d/.test(raw)) return false
  const numberValue = Number(raw.replace(',', '.'))
  return Number.isFinite(numberValue) && numberValue > 0 && numberValue < 1
}
