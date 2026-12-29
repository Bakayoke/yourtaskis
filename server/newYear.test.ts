import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allChallenges, getChallenge, pickNextChallenge } from './challenges.js'
import { newYearChallenges } from './challenges/newYear.js'
import { DECK_IDS } from './decks.js'

test('challenge ids are unique and new year ones can be looked up', () => {
  assert.equal(new Set(allChallenges.map((c) => c.id)).size, allChallenges.length)
  for (const c of newYearChallenges) assert.equal(getChallenge(c.id)?.title, c.title)
})

test('new year deck deals every new year challenge once, then regular ones', () => {
  const used: string[] = []
  for (let i = 0; i < newYearChallenges.length; i++) {
    const c = pickNextChallenge(used, { deckId: 'newyear' })
    assert.equal(c.onlyDeck, 'newyear')
    assert.ok(!used.includes(c.id))
    used.push(c.id)
  }
  assert.equal(pickNextChallenge(used, { deckId: 'newyear' }).onlyDeck, undefined)
})

test('other decks never deal new year challenges, even when exhausted', () => {
  const regular = allChallenges.filter((c) => !c.onlyDeck).map((c) => c.id)
  for (const deckId of DECK_IDS.filter((d) => d !== 'newyear')) {
    for (let i = 0; i < 500; i++) assert.equal(pickNextChallenge([], { deckId }).onlyDeck, undefined)
    for (let i = 0; i < 50; i++) assert.equal(pickNextChallenge(regular, { deckId }).onlyDeck, undefined)
  }
})

test('type votes work within the new year deck', () => {
  for (const type of ['speed', 'creative', 'subjective', 'endurance'] as const) {
    const c = pickNextChallenge([], { deckId: 'newyear', preferredType: type })
    assert.equal(c.type, type)
    assert.equal(c.onlyDeck, 'newyear')
  }
})
