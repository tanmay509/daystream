import cron from 'node-cron'
import { config } from '../config.js'
import { Message, Digest, Settings } from '../models.js'
import { mongoReady } from '../db.js'
import { assertTimezone, dayKey, dayRange, timeToCron } from '../lib/dayRange.js'
import { escapeHtml } from '../lib/llmJson.js'
import { analyzeTranscript } from './llm.js'
import { sendEmail } from './emailClient.js'

let task
let running = false
export const digestState = { running: false, lastError: '' }

export async function getSettings() {
  if (!mongoReady()) throw new Error('MongoDB is not connected.')
  return Settings.findByIdAndUpdate('app', {
    $setOnInsert: {
      digestEnabled: config.digestEnabled, digestTime: config.digestTime,
      timezone: config.timezone, notifyEmail: config.notifyEmail,
    },
  }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false }).lean()
}

export function validateSettings(input) {
  if (typeof input.digestEnabled !== 'boolean') throw new Error('Digest enabled must be true or false.')
  const digestTime = String(input.digestTime || '').trim()
  timeToCron(digestTime)
  const timezone = String(input.timezone || '').trim()
  assertTimezone(timezone)
  const notifyEmail = String(input.notifyEmail || '').trim()
  if (notifyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail)) throw new Error('Enter a valid email address.')
  return { digestEnabled: input.digestEnabled, digestTime, timezone, notifyEmail }
}

export async function saveSettings(input) {
  const values = validateSettings(input)
  const settings = await Settings.findByIdAndUpdate('app', { $set: values }, { upsert: true, returnDocument: 'after' }).lean()
  scheduleDigest(settings)
  return settings
}

function lineFor(message, timezone) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(message.timestamp)
  const body = message.text || (message.messageType !== 'text' ? '[' + message.messageType + ']' : '')
  const reply = message.reply?.text ? ' (reply to: ' + message.reply.text + ')' : ''
  return JSON.stringify({ time, chat: message.chatName || message.chatId, sender: message.senderName, text: body, reply })
}

// Split even a single unusually long message without breaking Unicode characters.
function splitLine(line, maxBytes) {
  if (Buffer.byteLength(line, 'utf8') <= maxBytes) return [line]
  const parts = []
  let part = ''
  let size = 0
  for (const char of line) {
    const bytes = Buffer.byteLength(char, 'utf8')
    if (size + bytes > maxBytes) {
      parts.push(part)
      part = ''
      size = 0
    }
    part += char
    size += bytes
  }
  if (part) parts.push(part)
  return parts
}

function emailContent(digest) {
  const notices = digest.notifications || []
  const lines = notices.map(n => [n.title, n.when, n.chat, n.detail].filter(Boolean).join(' · '))
  const subject = 'WhatsApp daily digest — ' + digest.day
  const text = [subject, '', digest.summary, '', ...lines.map(l => '• ' + l)].join('\n')
  const html = '<h2>' + escapeHtml(subject) + '</h2><p>' + escapeHtml(digest.summary) + '</p><ul>' +
    lines.map(l => '<li>' + escapeHtml(l) + '</li>').join('') + '</ul>'
  return { subject, text, html }
}

export async function runDigest({ day, trigger = 'manual', send = false } = {}) {
  if (running) throw new Error('A digest is already running.')
  if (!mongoReady()) throw new Error('MongoDB is not connected.')
  running = true
  digestState.running = true
  digestState.lastError = ''
  try {
    const settings = await getSettings()
    assertTimezone(settings.timezone)
    const selectedDay = day || dayKey(new Date(), settings.timezone)
    const { start, end } = dayRange(selectedDay, settings.timezone)
    if (dayKey(start, settings.timezone) !== selectedDay) throw new Error('Invalid calendar day.')
    const existing = await Digest.findOne({ day: selectedDay }).lean()
    if (trigger === 'schedule' && existing && !existing.error && existing.emailSent) return existing
    let count = 0
    const chats = new Set()
    const summaries = []
    const notifications = []
    const seen = new Set()
    let lines = []
    let chars = 0
    async function analyzeChunk() {
      if (!lines.length) return
      const result = await analyzeTranscript('Date: ' + selectedDay + '; timezone: ' + settings.timezone +
        '\nChat messages (JSON lines):\n' + lines.join('\n'))
      if (result.summary) summaries.push(result.summary)
      for (const n of result.notifications) {
        const key = [n.title, n.when, n.chat, n.detail].join('|').toLowerCase().replace(/\s+/g, ' ')
        if (!seen.has(key)) { seen.add(key); notifications.push(n) }
      }
      lines = []
      chars = 0
    }
    const cursor = Message.find({ timestamp: { $gte: start, $lt: end } }).sort({ timestamp: 1, _id: 1 }).lean().cursor()
    for await (const message of cursor) {
      count += 1
      chats.add(message.chatId)
      for (const line of splitLine(lineFor(message, settings.timezone), config.maxTranscriptBytes - 1)) {
        const size = Buffer.byteLength(line, 'utf8') + 1
        if (lines.length && (lines.length >= config.maxDigestMessages || chars + size > config.maxTranscriptBytes)) {
          await analyzeChunk()
        }
        lines.push(line)
        chars += size
      }
    }
    await analyzeChunk()
    const digest = {
      day: selectedDay, timezone: settings.timezone, ranAt: new Date(), messageCount: count,
      chatCount: chats.size, summary: summaries.join('\n\n').slice(0, 4000) || 'No messages were recorded for this day.',
      notifications, truncated: summaries.join('\n\n').length > 4000,
      emailTo: settings.notifyEmail, emailSent: false, emailError: '', error: '', trigger,
    }
    // Save analysis before attempting delivery, so a mail failure does not lose it.
    await Digest.findOneAndUpdate({ day: selectedDay }, { $set: digest }, { upsert: true, returnDocument: 'after' })
    if (send) {
      try {
        if (!settings.notifyEmail) throw new Error('Set a notification email in Settings.')
        await sendEmail({ to: settings.notifyEmail, ...emailContent(digest) })
        digest.emailSent = true
      } catch (error) { digest.emailError = error.message }
      await Digest.updateOne({ day: selectedDay }, { $set: { emailSent: digest.emailSent, emailError: digest.emailError } })
    }
    return Digest.findOne({ day: selectedDay }).lean()
  } catch (error) {
    digestState.lastError = error.message
    throw error
  } finally {
    running = false
    digestState.running = false
  }
}

export function scheduleDigest(settings) {
  task?.stop()
  task?.destroy?.()
  task = undefined
  if (!settings.digestEnabled) return
  assertTimezone(settings.timezone)
  const expression = timeToCron(settings.digestTime)
  task = cron.schedule(expression, () => {
    void runDigest({ trigger: 'schedule', send: true }).catch(error => {
      digestState.lastError = error.message
      console.error('Scheduled digest failed:', error.message)
    })
  }, { timezone: settings.timezone })
}

export function stopSchedule() {
  task?.stop()
  task?.destroy?.()
}
