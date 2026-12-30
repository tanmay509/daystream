import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { config, projectRoot, cloudinaryReady, llmReady } from './config.js'
import { connectDb, dbState, mongoReady } from './db.js'
import { Message, Digest } from './models.js'
import { dayKey, dayRange, escapeRegex } from './lib/dayRange.js'
import { presentMessage } from './services/media.js'
import { waState, connectWhatsApp, resetWhatsApp, stopWhatsApp } from './services/whatsapp.js'
import { digestState, getSettings, saveSettings, runDigest, scheduleDigest, stopSchedule } from './services/digest.js'

const app = express()
app.disable('x-powered-by')
const origins = new Set([config.frontendOrigin, 'http://localhost:' + config.port, 'http://127.0.0.1:' + config.port])
app.use((req, res, next) => {
  // Restrict the local dashboard to loopback hosts and trusted browser origins.
  const host = (req.headers.host || '').split(':')[0].toLowerCase()
  if (!['localhost', '127.0.0.1'].includes(host)) return res.status(403).json({ error: 'Host not allowed.' })
  if (req.headers.origin && !origins.has(req.headers.origin)) return res.status(403).json({ error: 'Origin not allowed.' })
  res.set('Cache-Control', 'no-store')
  next()
})
app.use(cors({ origin: (origin, cb) => cb(null, !origin || origins.has(origin)) }))
app.use(express.json({ limit: '32kb' }))
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Use application/json.' })
  }
  next()
})
const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
function requireDb(req, res, next) {
  if (!mongoReady()) return res.status(503).json({ error: 'MongoDB is not connected.' })
  next()
}

app.get('/api/status', route(async (req, res) => {
  const settings = mongoReady() ? await getSettings() : null
  res.json({
    database: mongoReady() ? 'connected' : dbState.status,
    whatsapp: waState, digest: digestState, settings,
    configured: { llm: llmReady(), cloudinary: cloudinaryReady(), email: Boolean(settings?.notifyEmail) },
  })
}))
app.get('/api/overview', requireDb, route(async (req, res) => {
  const settings = await getSettings()
  const day = dayKey(new Date(), settings.timezone)
  const { start, end } = dayRange(day, settings.timezone)
  const [totalMessages, todayMessages, chats, latestDigest, recent] = await Promise.all([
    Message.countDocuments(), Message.countDocuments({ timestamp: { $gte: start, $lt: end } }),
    Message.distinct('chatId'), Digest.findOne().sort({ day: -1 }).lean(),
    Message.find().sort({ timestamp: -1 }).limit(6).lean(),
  ])
  res.json({ day, totalMessages, todayMessages, chatCount: chats.length, latestDigest, recent: recent.map(presentMessage) })
}))
app.get('/api/chats', requireDb, route(async (req, res) => {
  const chats = await Message.aggregate([
    { $sort: { timestamp: -1 } },
    { $group: { _id: '$chatId', name: { $first: '$chatName' }, lastAt: { $first: '$timestamp' },
      lastText: { $first: '$text' }, count: { $sum: 1 } } },
    { $sort: { lastAt: -1 } },
  ])
  res.json({ chats })
}))
app.get('/api/messages', requireDb, route(async (req, res) => {
  const filter = {}
  if (req.query.chat) filter.chatId = String(req.query.chat).slice(0, 200)
  if (req.query.day) {
    const settings = await getSettings()
    const day = String(req.query.day)
    const { start, end } = dayRange(day, settings.timezone)
    if (dayKey(start, settings.timezone) !== day) throw new Error('Invalid calendar day.')
    filter.timestamp = { $gte: start, $lt: end }
  }
  if (req.query.q) filter.text = { $regex: escapeRegex(String(req.query.q).slice(0, 200)), $options: 'i' }
  const page = Math.max(1, Math.min(100000, Math.floor(Number(req.query.page) || 1)))
  const limit = 50
  const [messages, total] = await Promise.all([
    Message.find(filter).sort({ timestamp: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Message.countDocuments(filter),
  ])
  res.json({ messages: messages.map(presentMessage), total, page, pages: Math.max(1, Math.ceil(total / limit)) })
}))
app.get('/api/digests', requireDb, route(async (req, res) => {
  res.json({ digests: await Digest.find().sort({ day: -1 }).limit(100).lean() })
}))
app.post('/api/digests/run', requireDb, route(async (req, res) => {
  const digest = await runDigest({ day: req.body.day || undefined, send: req.body.send === true, trigger: 'manual' })
  res.json({ digest })
}))
app.put('/api/settings', requireDb, route(async (req, res) => {
  res.json({ settings: await saveSettings(req.body) })
}))
app.post('/api/whatsapp/connect', requireDb, route(async (req, res) => {
  await connectWhatsApp()
  res.json({ whatsapp: waState })
}))
app.post('/api/whatsapp/reset', requireDb, route(async (req, res) => {
  if (req.body.confirm !== true) return res.status(400).json({ error: 'Confirm session reset first.' })
  await resetWhatsApp()
  res.json({ whatsapp: waState })
}))

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }))
const webRoot = path.join(projectRoot, 'frontend', 'dist')
app.use(express.static(webRoot))
app.get('*', (req, res) => res.sendFile(path.join(webRoot, 'index.html'), error => {
  if (error && !res.headersSent) res.status(404).send('Start the frontend with npm run dev.')
}))
app.use((error, req, res, next) => {
  console.error('Request failed:', error.message)
  if (res.headersSent) return next(error)
  res.status(400).json({ error: error.message || 'Request failed.' })
})

let initializing = false
let initialized = false
async function initialize() {
  if (initializing || initialized) return
  initializing = true
  try {
    if (!mongoReady()) await connectDb()
    if (mongoReady()) {
      // Ensure the compound message index exists before accepting incoming history.
      await Promise.all([Message.init(), Digest.init()])
      scheduleDigest(await getSettings())
      await connectWhatsApp()
      initialized = true
    }
  } catch (error) { console.error('Initialization failed:', error.message) }
  finally { initializing = false }
}
const server = app.listen(config.port, '127.0.0.1', () => {
  console.log('Backend listening on http://127.0.0.1:' + config.port)
  void initialize()
})
const retry = setInterval(() => { void initialize() }, 15000)
function shutdown() {
  clearInterval(retry)
  stopSchedule()
  stopWhatsApp()
  server.close(() => process.exit(0))
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
