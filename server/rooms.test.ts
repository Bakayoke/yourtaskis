import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allChallenges } from './challenges.js'
import type { Challenge } from './challengeTypes.js'
import { challengeMatchesDeck } from './decks.js'
import {
  backToLobby,
  createRoom,
  crowdVote,
  endChallenge,
  endGame,
  getRoom,
  handleDisconnect,
  joinRoom,
  leaveParty,
  nextRound,
  queueCustomChallenge,
  scorePlayer,
  startGame,
  submitResponse,
  toPublicRoom,
  transferAbsentHosts,
  voteNextType,
} from './rooms.js'

let sockets = 0

function setup(names: string[]) {
  const hostSocket = `s${sockets++}`
  const { room, playerId: host } = createRoom('Värd', hostSocket)
  const players = names.map((name) => {
    const res = joinRoom(room.code, name, `s${sockets++}`)
    assert.ok(!('error' in res))
    return res.playerId
  })
  return { room, code: room.code, host, hostSocket, players }
}

const custom = {
  title: 'Eget',
  description: 'Skriv något',
  type: 'subjective' as const,
  submissionMode: 'text' as const,
}

function judgeAll(code: string, host: string, players: string[]) {
  endChallenge(code, host)
  for (const p of players) scorePlayer(code, host, p, 3)
}

test('drafts are accepted just after the challenge closes, but not later', () => {
  const { room, code, host, players } = setup(['A', 'B'])
  queueCustomChallenge(code, host, custom)
  startGame(code, host)
  endChallenge(code, host)

  assert.ok(!('error' in submitResponse(code, players[0]!, 'utkast')))
  assert.equal(room.status, 'judging')
  assert.equal(room.submissions[0]?.payload, 'utkast')
  assert.ok('error' in submitResponse(code, players[0]!, 'igen'))

  room.judgingStartedAt = Date.now() - 60_000
  assert.ok('error' in submitResponse(code, players[1]!, 'för sent'))
})

test('a custom challenge from the lobby is played first', () => {
  const { room, code, host } = setup(['A', 'B'])
  queueCustomChallenge(code, host, custom)
  startGame(code, host)
  assert.equal(toPublicRoom(room, host).challenge?.title, 'Eget')
})

test('type votes do not replace a queued custom challenge', () => {
  const { room, code, host, players } = setup(['A', 'B'])
  startGame(code, host)
  judgeAll(code, host, players)
  queueCustomChallenge(code, host, custom)
  voteNextType(code, players[0]!, 'speed')
  nextRound(code, host)
  assert.equal(toPublicRoom(room, host).challenge?.title, 'Eget')
})

test('an absent host is replaced mid-game after the grace period', () => {
  const { room, code, host, hostSocket, players } = setup(['A', 'B'])
  startGame(code, host)
  handleDisconnect(hostSocket)

  const now = Date.now()
  assert.ok(!transferAbsentHosts(now).includes(code))
  assert.ok(!transferAbsentHosts(now + 60_000).includes(code))
  assert.ok(transferAbsentHosts(now + 4 * 60_000).includes(code))
  assert.equal(room.hostId, players[0])
  assert.equal(room.players.find((p) => p.id === host)?.pendingRound, true)
  assert.ok(!('error' in endChallenge(code, players[0]!)))
})

test('a host who leaves mid-round hands over without stalling the round', () => {
  const { room, code, host, players } = setup(['A', 'B', 'C'])
  queueCustomChallenge(code, host, custom)
  startGame(code, host)
  submitResponse(code, players[1]!, 'b')
  submitResponse(code, players[2]!, 'c')
  leaveParty(code, host)
  assert.equal(room.hostId, players[0])
  assert.equal(room.status, 'judging')
})

test('a host who leaves after the game passes on play again and keeps the scoreboard', () => {
  const { room, code, host, players } = setup(['A', 'B'])
  startGame(code, host)
  judgeAll(code, host, players)
  endGame(code, host)
  leaveParty(code, host)
  assert.equal(toPublicRoom(room, players[1]!).scores.length, 2)
  assert.ok(!('error' in backToLobby(code, room.hostId)))
})

test('the last person to leave closes the room in any phase', () => {
  const { code, host, players } = setup(['A', 'B'])
  startGame(code, host)
  for (const p of players) leaveParty(code, p)
  assert.ok('closed' in leaveParty(code, host))
  assert.equal(getRoom(code), undefined)
})

test('crowd rounds need three voters', () => {
  for (const names of [['A', 'B'], ['A', 'B', 'C']]) {
    const { room, code, host, players } = setup(names)
    startGame(code, host)
    judgeAll(code, host, players)
    nextRound(code, host)
    judgeAll(code, host, players)
    nextRound(code, host)
    assert.equal(room.roundIndex, 3)
    assert.equal(room.judgingMode, names.length === 3 ? 'crowd' : 'host')
  }
})

test('a crowd vote falls back to the host when a voter leaves', () => {
  const { room, code, host, players } = setup(['A', 'B', 'C'])
  startGame(code, host)
  judgeAll(code, host, players)
  nextRound(code, host)
  judgeAll(code, host, players)
  nextRound(code, host)
  endChallenge(code, host)
  crowdVote(code, players[0]!, players[1]!)
  leaveParty(code, players[2]!)
  assert.equal(room.judgingMode, 'host')
  assert.equal(room.status, 'judging')
})

test('family and mild decks drop alcohol but keep innocent words', () => {
  const make = (description: string): Challenge => ({ id: 'x', title: 'T', description, type: 'speed' })
  for (const deck of ['family', 'mild'] as const) {
    for (const ok of ['Snabbast vinner', 'Följ testledaren', 'Rita en vinter']) {
      assert.equal(challengeMatchesDeck(make(ok), deck), true, ok)
    }
    for (const bad of ['Drick upp', 'Ta en shot', 'Öppna en öl', 'Balansera ett vinglas']) {
      assert.equal(challengeMatchesDeck(make(bad), deck), false, bad)
    }
  }
  const winner = allChallenges.find((c) => !c.onlyDeck && /vinner/.test(c.description))
  assert.ok(winner && challengeMatchesDeck(winner, 'family'))
})
