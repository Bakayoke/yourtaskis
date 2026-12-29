import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server, type Socket } from 'socket.io'
import {
  buildSnapshot,
  createRedisAdapterClients,
  flushPersist,
  initPersist,
  loadSnapshot,
  persistDiagnostics,
  scheduleSave,
  subscribeRoomUpdates,
} from './persist.js'
import {
  adminStatsTokenConfigured,
  configureGameStatsFileDir,
  getGameStartStats,
  loadGameStatsFromFile,
  renderGameStatsHtml,
  verifyAdminStatsToken,
} from './gameStats.js'
import {
  addReaction,
  allRooms,
  backToLobby,
  closeLobby,
  createRoom,
  endChallenge,
  endGame,
  getBinding,
  getRoom,
  handleDisconnect,
  hydrateRoom,
  joinRoom,
  nextRound,
  onPhaseTimeout,
  previewRoom,
  pruneIdleRooms,
  removePlayer,
  reconnectSocket,
  restoreRooms,
  roomsNeedingTick,
  scorePlayer,
  setBroadcastHook,
  setMaxRounds,
  setPersistHook,
  setEvictSocketHook,
  leaveParty,
  syncRoomFromStore,
  startGame,
  submitResponse,
  toPublicRoom,
  transferAbsentHosts,
  voteNextType,
  setDeck,
  skipUpcomingChallenge,
  queueCustomChallenge,
  crowdVote,
  finishCrowdVoting,
} from './rooms.js'
import { sessionTokenFor } from './sessionTokens.js'
import { hardenSocket, installProcessGuards } from './socketGuard.js'

installProcessGuards()

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3001
const isProd = process.env.NODE_ENV === 'production'

const app = express()
const httpServer = createServer(app)

function resolveCorsOrigin():
  | boolean
  | string[]
  | ((origin: string | undefined, cb: (err: Error | null, allow?: boolean | string) => void) => void) {
  const extras =
    process.env.CORS_ORIGIN?.split(',')
      .map((s) => s.trim())
      .filter(Boolean) ?? []
  const allowed = new Set([
    'https://yourtaskis.com',
    'https://www.yourtaskis.com',
    ...extras,
  ])

  return (origin, cb) => {
    if (!origin) {
      cb(null, true)
      return
    }
    if (
      allowed.has(origin) ||
      origin.endsWith('.up.railway.app') ||
      origin.endsWith('.workers.dev') ||
      origin.startsWith('http://localhost:')
    ) {
      cb(null, origin)
      return
    }
    cb(null, false)
  }
}

const corsOrigin = resolveCorsOrigin()

const io = new Server(httpServer, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true,
  },
})

function persistNow() {
  scheduleSave(buildSnapshot(allRooms()))
}

setPersistHook(persistNow)
setBroadcastHook(broadcastRoom)
setEvictSocketHook((socketId) => {
  io.of('/').sockets.get(socketId)?.disconnect(true)
})

function socketsInRoom(code: string, exceptPlayerId?: string): Socket[] {
  const out: Socket[] = []
  for (const [, socket] of io.of('/').sockets) {
    const binding = getBinding(socket.id)
    if (!binding || binding.code !== code) continue
    if (exceptPlayerId && binding.playerId === exceptPlayerId) continue
    out.push(socket)
  }
  return out
}

function broadcastRoom(code: string) {
  const room = getRoom(code)
  if (!room) return
  for (const [, socket] of io.of('/').sockets) {
    const binding = getBinding(socket.id)
    if (!binding || binding.code !== code) continue
    socket.emit('room', toPublicRoom(room, binding.playerId))
  }
}

app.use(cors({ origin: corsOrigin, credentials: true }))
app.use(express.json({ limit: '2mb' }))

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'yourtaskis',
    rooms: [...allRooms()].length,
    persist: persistDiagnostics(),
  })
})

app.get('/api/room/:code/preview', async (req, res) => {
  const code = String(req.params.code ?? '')
  await hydrateRoom(code)
  const preview = previewRoom(code)
  if (!preview) {
    res.status(404).json({ error: 'Hittade inget spel med den koden' })
    return
  }
  res.json(preview)
})

app.get('/api/admin/stats', async (req, res) => {
  if (!adminStatsTokenConfigured()) {
    res.status(503).json({ error: 'Admin stats not configured (set ADMIN_STATS_TOKEN)' })
    return
  }
  const header = req.headers['x-admin-token']
  const token = String((typeof header === 'string' && header) || req.query.token || '')
  if (!verifyAdminStatsToken(token)) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  try {
    const stats = await getGameStartStats()
    const liveRooms = [...allRooms()].length
    const format = String(req.query.format ?? 'json').toLowerCase()
    if (format === 'html') {
      res.type('html').send(renderGameStatsHtml(stats, liveRooms))
      return
    }
    res.json({ ok: true, liveRooms, ...stats })
  } catch (e) {
    console.error(e)
    res.status(500).json({ error: 'Could not load stats' })
  }
})

io.on('connection', (socket) => {
  hardenSocket(socket)

  function bindingFrom(payload?: {
    code?: unknown
    roomCode?: unknown
    playerId?: unknown
    sessionToken?: unknown
  }) {
    let binding = getBinding(socket.id)
    const code = payload?.roomCode ?? payload?.code
    if (!binding && code && payload?.playerId) {
      const rebound = reconnectSocket(String(code), String(payload.playerId), socket.id, payload.sessionToken)
      if (!('error' in rebound)) binding = getBinding(socket.id)
    }
    return binding
  }

  socket.on('create', async (payload, ack) => {
    try {
      const name = String(payload?.name ?? '')
      const { room, playerId } = createRoom(name, socket.id)
      const sessionToken = sessionTokenFor(room, playerId)
      persistNow()
      await flushPersist()
      ack?.({ ok: true, playerId, room: toPublicRoom(room, playerId), sessionToken })
      broadcastRoom(room.code)
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte skapa rum' })
    }
  })

  socket.on('join', async (payload, ack) => {
    try {
      const code = String(payload?.code ?? '')
      await hydrateRoom(code)
      const result = joinRoom(code, String(payload?.name ?? ''), socket.id)
      if ('error' in result) {
        ack?.({ ok: false, error: result.error })
        return
      }
      ack?.({
        ok: true,
        playerId: result.playerId,
        room: toPublicRoom(result.room, result.playerId),
        sessionToken: sessionTokenFor(result.room, result.playerId),
      })
      broadcastRoom(result.room.code)
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte gå med' })
    }
  })

  socket.on('rejoin', async (payload, ack) => {
    try {
      const code = String(payload?.code ?? '')
      await syncRoomFromStore(code)
      const result = reconnectSocket(code, String(payload?.playerId ?? ''), socket.id, payload?.sessionToken)
      if ('error' in result) {
        ack?.({ ok: false, error: result.error })
        return
      }
      const binding = getBinding(socket.id)
      ack?.({
        ok: true,
        playerId: binding!.playerId,
        room: toPublicRoom(result, binding!.playerId),
        sessionToken: sessionTokenFor(result, binding!.playerId),
      })
      broadcastRoom(result.code)
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte återansluta' })
    }
  })

  socket.on('setMaxRounds', async (payload, ack) => {
    try {
      const code = String(payload?.roomCode ?? payload?.code ?? '')
      if (code) await hydrateRoom(code)
      const binding = bindingFrom(payload)
      if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
      const result = setMaxRounds(binding.code, binding.playerId, Number(payload?.maxRounds ?? 0))
      if ('error' in result) return ack?.({ ok: false, error: result.error })
      ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
      broadcastRoom(result.code)
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte ändra antal rundor' })
    }
  })

  socket.on('startGame', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = startGame(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('endChallenge', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = endChallenge(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('submitResponse', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = submitResponse(binding.code, binding.playerId, String(payload?.payload ?? ''))
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('scorePlayer', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = scorePlayer(
      binding.code,
      binding.playerId,
      String(payload?.targetId ?? ''),
      Number(payload?.points ?? 0),
    )
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('nextRound', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = nextRound(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('backToLobby', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = backToLobby(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('closeLobby', async (payload, ack) => {
    try {
      const binding = bindingFrom(payload)
      if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
      const code = binding.code
      const notify = socketsInRoom(code, binding.playerId)
      const result = closeLobby(code, binding.playerId)
      if ('error' in result) return ack?.({ ok: false, error: result.error })
      for (const s of notify) s.emit('roomClosed', { reason: 'lobby' })
      await flushPersist()
      ack?.({ ok: true, closed: true })
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte avsluta lobbyn' })
    }
  })

  socket.on('removePlayer', (payload, ack) => {
    try {
      const binding = bindingFrom(payload)
      if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
      const targetId = String(payload?.targetId ?? '')
      const result = removePlayer(binding.code, binding.playerId, targetId)
      if ('error' in result) return ack?.({ ok: false, error: result.error })
      for (const socketId of result.kickedSocketIds) {
        const s = io.of('/').sockets.get(socketId)
        s?.emit('kicked')
      }
      ack?.({ ok: true, room: toPublicRoom(result.room, binding.playerId) })
      broadcastRoom(result.room.code)
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte ta bort deltagare' })
    }
  })

  socket.on('endGame', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = endGame(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('addReaction', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = addReaction(
      binding.code,
      binding.playerId,
      String(payload?.targetId ?? ''),
      String(payload?.emoji ?? '') as 'laugh' | 'fire' | 'skull',
    )
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('voteNextType', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = voteNextType(
      binding.code,
      binding.playerId,
      String(payload?.vote ?? '') as 'speed' | 'creative' | 'subjective' | 'endurance' | 'surprise',
    )
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('setDeck', async (payload, ack) => {
    try {
      const code = String(payload?.roomCode ?? payload?.code ?? '')
      if (code) await hydrateRoom(code)
      const binding = bindingFrom(payload)
      if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
      const result = setDeck(binding.code, binding.playerId, String(payload?.deckId ?? 'classic'))
      if ('error' in result) return ack?.({ ok: false, error: result.error })
      ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
      broadcastRoom(result.code)
    } catch (e) {
      console.error(e)
      ack?.({ ok: false, error: 'Kunde inte ändra spellista' })
    }
  })

  socket.on('skipUpcomingChallenge', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = skipUpcomingChallenge(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('queueCustomChallenge', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = queueCustomChallenge(binding.code, binding.playerId, {
      title: String(payload?.title ?? ''),
      description: String(payload?.description ?? ''),
      type: String(payload?.type ?? 'creative') as 'speed' | 'creative' | 'subjective' | 'endurance',
      submissionMode: payload?.submissionMode as 'draw' | 'text' | 'physical' | undefined,
      timeLimitSeconds:
        payload?.timeLimitSeconds != null ? Number(payload.timeLimitSeconds) : undefined,
    })
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('crowdVote', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = crowdVote(binding.code, binding.playerId, String(payload?.targetId ?? ''))
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('finishCrowdVoting', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = finishCrowdVoting(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    ack?.({ ok: true, room: toPublicRoom(result, binding.playerId) })
    broadcastRoom(result.code)
  })

  socket.on('leaveParty', (payload, ack) => {
    const binding = bindingFrom(payload)
    if (!binding) return ack?.({ ok: false, error: 'Inte i ett rum' })
    const result = leaveParty(binding.code, binding.playerId)
    if ('error' in result) return ack?.({ ok: false, error: result.error })
    if ('closed' in result) {
      for (const s of socketsInRoom(binding.code, binding.playerId)) {
        s.emit('roomClosed', { reason: 'lobby' })
      }
      ack?.({ ok: true, closed: true })
      return
    }
    ack?.({ ok: true, room: toPublicRoom(result.room, binding.playerId) })
    broadcastRoom(result.room.code)
  })

  socket.on('disconnect', () => {
    const binding = getBinding(socket.id)
    handleDisconnect(socket.id)
    if (binding) broadcastRoom(binding.code)
  })
})

setInterval(() => {
  for (const room of roomsNeedingTick()) {
    onPhaseTimeout(room)
    broadcastRoom(room.code)
  }
}, 250)

setInterval(() => {
  for (const code of transferAbsentHosts()) broadcastRoom(code)
}, 10_000)

setInterval(() => {
  pruneIdleRooms()
}, 30_000)

// The client is served by Cloudflare; only serve a local build if one exists.
const clientDist = path.join(__dirname, '../client/dist')
if (isProd && existsSync(path.join(clientDist, 'index.html'))) {
  const dist = clientDist
  app.use(express.static(dist))
  app.get('/{*path}', (_req, res) => {
    res.sendFile(path.join(dist, 'index.html'))
  })
}

async function main() {
  const { backend } = await initPersist()
  let statsDir = process.env.YOURTASKIS_DATA_DIR?.trim() || null
  if (!statsDir) {
    try {
      await access('/data')
      statsDir = '/data'
    } catch {
      statsDir = null
    }
  }
  configureGameStatsFileDir(statsDir)
  await loadGameStatsFromFile()

  const snap = await loadSnapshot()
  if (snap) {
    restoreRooms(snap.rooms)
    console.log(`Restored ${snap.rooms.length} rooms`)
  }
  console.log(`Persist backend: ${backend ?? 'memory'}`)
  if (!backend) {
    console.warn('WARNING: No REDIS_URL — rooms live only in memory.')
  }

  const adapterClients = await createRedisAdapterClients()
  if (adapterClients) {
    const { createAdapter } = await import('@socket.io/redis-adapter')
    io.adapter(createAdapter(adapterClients.pubClient, adapterClients.subClient))
    console.log('Socket.io Redis adapter enabled')
  }

  await subscribeRoomUpdates((code) => {
    void syncRoomFromStore(code).then((room) => {
      if (room) broadcastRoom(code)
    })
  })

  httpServer.listen(PORT, () => {
    console.log(`Your Task Is API on :${PORT}`)
  })
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

process.on('SIGTERM', () => {
  void flushPersist().finally(() => process.exit(0))
})
