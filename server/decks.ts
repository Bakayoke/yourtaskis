import type { Challenge, SubmissionMode } from './challengeTypes.js'

function submissionModeFor(challenge: Challenge): SubmissionMode {
  if (challenge.submissionMode) return challenge.submissionMode
  if (challenge.type === 'endurance') return 'physical'
  if (challenge.description.includes('Rita') || challenge.description.includes('rita')) return 'draw'
  if (challenge.description.includes('Skriv') || challenge.description.includes('skriv')) return 'text'
  return 'physical'
}

export type DeckId = 'classic' | 'family' | 'mild' | 'wild' | 'creative' | 'newyear'

export const DECK_IDS: DeckId[] = ['classic', 'family', 'mild', 'wild', 'creative', 'newyear']

/** Whole words only: a bare "vin" would also hit "vinner", and "öl" hits "följ". */
const SPICY =
  /(?<!\p{L})(?:shot(?:s|ta\p{L}*)?|fylla|stripp\p{L}*|sex|sexig\p{L}*|alkohol\p{L}*|nsfw|öl(?:en|et|glas\p{L}*|burk\p{L}*)?|vin(?:et|glas\p{L}*|flask\p{L}*)?|drick\p{L}*)(?!\p{L})/iu

export function normalizeDeckId(value: unknown): DeckId {
  if (typeof value === 'string' && (DECK_IDS as string[]).includes(value)) {
    return value as DeckId
  }
  return 'classic'
}

export function challengeMatchesDeck(challenge: Challenge, deckId: DeckId): boolean {
  if (challenge.onlyDeck) return challenge.onlyDeck === deckId
  if (deckId === 'newyear') return false
  if (deckId === 'classic') return true

  const mode = submissionModeFor(challenge)
  const text = `${challenge.title} ${challenge.description}`

  if (deckId === 'family') {
    if (SPICY.test(text)) return false
    if (mode === 'physical' && /lök|shots|stripp|shots/i.test(text)) return false
    return true
  }

  if (deckId === 'mild') {
    return !SPICY.test(text)
  }

  if (deckId === 'wild') {
    return (
      challenge.type === 'speed' ||
      challenge.type === 'endurance' ||
      mode === 'physical'
    )
  }

  if (deckId === 'creative') {
    return challenge.type === 'creative' || mode === 'draw' || mode === 'text'
  }

  return true
}
