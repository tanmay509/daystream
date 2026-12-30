import makeWASocket, {
  Browsers, DisconnectReason, downloadMediaMessage, useMultiFileAuthState,
} from 'baileys'
import pino from 'pino'
import QRCode from 'qrcode'
import fs from 'node:fs/promises'
import { config, cloudinaryReady } from '../config.js'
import { mongoReady } from '../db.js'
import { Message } from '../models.js'
import { classifyContent, unwrapContent, toDate, jidUser, shouldIgnoreJid } from '../lib/extract.js'
import { uploadBuffer } from './media.js'

const logger = pino({ level: 'silent' })
export const waState = { connection: 'idle', qr: '', user: '', error: '', saved: 0 }
let socket
let generation = 0
let retryTimer
let queue = Promise.resolve()
let mediaQueue = Promise.resolve()
const names = new Map()

function remember(items = []) {
  for (const item of items) {
    if (item.id && (item.name || item.notify || item.subject)) {
      names.set(item.id, item.name || item.notify || item.subject)
    }
  }
}

async function saveMessage(raw, source, sock) {
  const key = raw.key || {}
  const chatId = key.remoteJid
  if (!key.id || shouldIgnoreJid(chatId) || !raw.message || !mongoReady()) return
  const content = unwrapContent(raw.message)
  const info = classifyContent(content)
  if (!info) return
  const senderId = key.fromMe ? 'self' : (key.participant || chatId)
  const timestamp = toDate(raw.messageTimestamp)
  const record = {
    waMessageId: key.id, chatId, chatName: names.get(chatId) || jidUser(chatId),
    senderId, senderName: key.fromMe ? 'You' : (raw.pushName || names.get(senderId) || jidUser(senderId)),
    fromMe: Boolean(key.fromMe), messageType: info.type, text: info.text,
    mediaMime: info.mimetype || '', fileName: info.fileName || '',
    reply: info.reply, timestamp, source,
  }
  const identity = { chatId, waMessageId: key.id, fromMe: record.fromMe, senderId }
  const result = await Message.updateOne(identity, { $setOnInsert: record }, { upsert: true })
  if (!result.upsertedCount) return
  waState.saved += 1
  const cutoff = Date.now() - config.historyMediaDays * 86400000
  const eligible = source === 'live' || (config.historyMediaDays > 0 && timestamp.getTime() >= cutoff)
  if (!info.hasMedia || !eligible || !cloudinaryReady()) return
  // WhatsApp view-once media is intentionally not downloaded.
  if (raw.message.viewOnceMessage || raw.message.viewOnceMessageV2 || raw.message.viewOnceMessageV2Extension || content?.imageMessage?.viewOnce || content?.videoMessage?.viewOnce) return
  // Upload separately so slow media transfers do not hold up message storage.
  mediaQueue = mediaQueue.then(async () => {
    try {
      const buffer = await downloadMediaMessage(raw, 'buffer', {}, {
        logger, reuploadRequest: sock.updateMediaMessage,
      })
      const upload = await uploadBuffer(buffer, { messageType: info.type, mimetype: info.mimetype, fileName: info.fileName })
      await Message.updateOne(identity, {
        $set: { mediaPublicId: upload.publicId, mediaResourceType: upload.resourceType },
      })
    } catch (error) {
      await Message.updateOne(identity, { $set: { mediaError: 'Media upload failed' } })
      console.error('Media upload failed:', error.message)
    }
  }).catch(error => console.error('Media queue failed:', error.message))
}

function enqueue(messages, source, sock) {
  queue = queue.then(async () => {
    for (const raw of messages || []) {
      try { await saveMessage(raw, source, sock) }
      catch (error) { console.error('Message storage failed:', error.message) }
    }
  }).catch((error) => console.error('Message queue failed:', error.message))
}

export async function connectWhatsApp() {
  if (socket || waState.connection === 'connecting') return
  if (!mongoReady()) {
    waState.connection = 'error'
    waState.error = 'Connect MongoDB before pairing WhatsApp.'
    return
  }
  const current = ++generation
  waState.connection = 'connecting'
  waState.error = ''
  waState.qr = ''
  try {
    await fs.mkdir(config.sessionPath, { recursive: true, mode: 0o700 })
    const { state, saveCreds } = await useMultiFileAuthState(config.sessionPath)
    if (current !== generation) return
    const sock = makeWASocket({
      auth: state, logger, browser: Browsers.ubuntu('Daily Digest'),
      markOnlineOnConnect: false, syncFullHistory: true,
    })
    socket = sock
    sock.ev.on('creds.update', saveCreds)
    for (const event of ['contacts.upsert', 'contacts.update', 'chats.upsert', 'chats.update']) {
      sock.ev.on(event, remember)
    }
    sock.ev.on('messaging-history.set', ({ messages, contacts, chats }) => {
      remember(contacts)
      remember(chats)
      enqueue(messages, 'history', sock)
    })
    sock.ev.on('messages.upsert', ({ messages, type }) => enqueue(messages, type === 'notify' ? 'live' : 'history', sock))
    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (current !== generation) return
      if (qr) {
        try {
          const image = await QRCode.toDataURL(qr)
          if (current === generation && waState.connection !== 'connected') {
            waState.qr = image
            waState.connection = 'pairing'
          }
        } catch (error) { waState.error = error.message }
      }
      if (connection === 'open') {
        waState.connection = 'connected'
        waState.qr = ''
        waState.user = sock.user?.name || jidUser(sock.user?.id)
        waState.error = ''
      }
      if (connection === 'close') {
        socket = undefined
        waState.qr = ''
        waState.user = ''
        const code = lastDisconnect?.error?.output?.statusCode
        if (code === DisconnectReason.loggedOut) {
          waState.connection = 'logged_out'
          waState.error = 'Session expired. Reset the session to pair again.'
        } else {
          waState.connection = 'disconnected'
          waState.error = 'Connection closed. Reconnecting…'
          retryTimer = setTimeout(() => { void connectWhatsApp() }, 5000)
        }
      }
    })
  } catch (error) {
    socket = undefined
    waState.connection = 'error'
    waState.error = error.message
    console.error('WhatsApp connection failed:', error.message)
  }
}

export function stopWhatsApp() {
  generation += 1
  clearTimeout(retryTimer)
  if (socket) {
    socket.end(undefined)
    socket = undefined
  }
  waState.connection = 'disconnected'
  waState.qr = ''
  waState.user = ''
}

export async function resetWhatsApp() {
  stopWhatsApp()
  // Keep a recoverable copy of the old session instead of deleting it.
  try {
    await fs.rename(config.sessionPath, config.sessionPath + '.backup-' + Date.now())
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  waState.error = ''
  await connectWhatsApp()
}
