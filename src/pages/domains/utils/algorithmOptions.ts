/**
 * The pseudonymization algorithms offered for a domain. The label names what a pseudonym
 * consists of; the description is shown below the selection and explains how it is formed.
 */
export const algorithmOptions = [
  { labelKey: 'algorithms.randomCustomAlphabet', descriptionKey: 'algorithmDescriptions.randomCustomAlphabet', value: 'RANDOM' },
  { labelKey: 'algorithms.randomNumbers', descriptionKey: 'algorithmDescriptions.randomNumbers', value: 'RANDOM_NUM' },
  { labelKey: 'algorithms.randomHexadecimal', descriptionKey: 'algorithmDescriptions.randomHexadecimal', value: 'RANDOM_HEX' },
  { labelKey: 'algorithms.randomLetters', descriptionKey: 'algorithmDescriptions.randomLetters', value: 'RANDOM_LET' },
  { labelKey: 'algorithms.randomLettersAndNumbers', descriptionKey: 'algorithmDescriptions.randomLettersAndNumbers', value: 'RANDOM_SYM' },
  {
    labelKey: 'algorithms.randomLettersAndNumbersWithoutBios',
    descriptionKey: 'algorithmDescriptions.randomLettersAndNumbersWithoutBios',
    value: 'RANDOM_SYM_BIOS'
  },
  { labelKey: 'algorithms.consecutiveNumbers', descriptionKey: 'algorithmDescriptions.consecutiveNumbers', value: 'CONSECUTIVE' },
  { labelKey: 'algorithms.md5', descriptionKey: 'algorithmDescriptions.hash', value: 'MD5' },
  { labelKey: 'algorithms.sha1', descriptionKey: 'algorithmDescriptions.hash', value: 'SHA1' },
  { labelKey: 'algorithms.sha2', descriptionKey: 'algorithmDescriptions.hash', value: 'SHA2' },
  { labelKey: 'algorithms.sha3', descriptionKey: 'algorithmDescriptions.hash', value: 'SHA3' },
  { labelKey: 'algorithms.blake3', descriptionKey: 'algorithmDescriptions.hash', value: 'BLAKE3' },
  { labelKey: 'algorithms.xxHash', descriptionKey: 'algorithmDescriptions.hash', value: 'XXHASH' }
]

/**
 * Finds the description key of an algorithm, e.g. to explain the selected algorithm.
 *
 * @param algorithm the algorithm identifier, in any case
 * @returns the translation key of its description, or undefined for an unknown algorithm
 */
export function algorithmDescriptionKey(algorithm?: string | null): string | undefined {
  const normalized = String(algorithm ?? '').trim().toUpperCase()
  return algorithmOptions.find((option) => option.value === normalized)?.descriptionKey
}

export function defaultAlphabetForAlgorithm(algorithm: string): string {
  switch (algorithm.trim().toUpperCase()) {
    case 'MD5':
    case 'SHA1':
    case 'SHA2':
    case 'SHA3':
    case 'BLAKE3':
    case 'XXHASH':
    case 'RANDOM_HEX':
      return 'HEXADECIMAL_ALPHABET'
    case 'CONSECUTIVE':
    case 'RANDOM_NUM':
      return 'NUMBERS_ONLY_ALPHABET'
    case 'RANDOM_LET':
      return 'LETTERS_ONLY_ALPHABET'
    case 'RANDOM_SYM_BIOS':
      return 'LETTERS_AND_NUMBERS_WITHOUT_BIOS_ALPHABET'
    case 'RANDOM_SYM':
      return 'LETTERS_AND_NUMBERS_ALPHABET'
    case 'RANDOM':
      return 'CUSTOM_ALPHABET'
    default:
      return 'LETTERS_AND_NUMBERS_ALPHABET'
  }
}
