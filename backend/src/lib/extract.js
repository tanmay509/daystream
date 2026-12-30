const WRAPPERS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'editedMessage',
]

const SKIP = new Set([
  'protocolMessage',
  'reactionMessage',
  'senderKeyDistributionMessage',
  'pollUpdateMessage',
  'encReactionMessage',
  'keepInChatMessage',
])

export function unwrapContent(message) {
  let current = message
  for (let i = 0; i < 5 && current; i += 1) {
    const key = WRAPPERS.find((name) => current[name]?.message)
    if (!key) return current
    current = current[key].message
  }
  return current
}

function quoteFrom(contextInfo) {
  if (!contextInfo?.quotedMessage) return null
  const inner = classifyContent(unwrapContent(contextInfo.quotedMessage), { withReply: false })
  if (!inner) return null
  const text = inner.text || (inner.hasMedia ? `[${inner.type}]` : '[message]')
  return {
    senderId: contextInfo.participant || '',
    senderName: '',
    text: text.slice(0, 500),
  }
}

function pack(type, text, contextInfo, extra = {}, withReply = true) {
  return {
    type,
    text: text || '',
    hasMedia: false,
    mimetype: null,
    fileName: null,
    reply: withReply ? quoteFrom(contextInfo) : null,
    ...extra,
  }
}

/**
 * Turn one unwrapped WhatsApp message into the fields we store.
 * Returns null for bookkeeping messages (reactions, receipts, key exchange).
 */
export function classifyContent(content, { withReply = true } = {}) {
  if (!content || typeof content !== 'object') return null
  if (SKIP.has(Object.keys(content).find((key) => content[key] && SKIP.has(key)) || '')) return null
  if ([...SKIP].some((key) => content[key])) return null

  if (typeof content.conversation === 'string') {
    return pack('text', content.conversation, null, {}, withReply)
  }
  if (content.extendedTextMessage) {
    const body = content.extendedTextMessage
    return pack('text', body.text || '', body.contextInfo, {}, withReply)
  }

  const mediaKeys = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['documentMessage', 'document'],
    ['stickerMessage', 'sticker'],
  ]
  for (const [key, type] of mediaKeys) {
    const media = content[key]
    if (!media) continue
    let messageType = type
    if (key === 'videoMessage' && media.gifPlayback) messageType = 'gif'
    if (key === 'imageMessage' && media.mimetype === 'image/gif') messageType = 'gif'
    return pack(messageType, media.caption || '', media.contextInfo, {
      hasMedia: true,
      mimetype: media.mimetype || null,
      fileName: media.fileName || null,
    }, withReply)
  }

  if (content.contactMessage) {
    const name = content.contactMessage.displayName || 'unknown'
    return pack('text', `Contact: ${name}`, content.contactMessage.contextInfo, {}, withReply)
  }
  if (content.locationMessage) {
    const loc = content.locationMessage
    return pack(
      'text',
      `Location: ${loc.degreesLatitude}, ${loc.degreesLongitude}`,
      loc.contextInfo,
      {},
      withReply,
    )
  }
  const poll = content.pollCreationMessage || content.pollCreationMessageV3
  if (poll) return pack('text', `Poll: ${poll.name || ''}`.trim(), null, {}, withReply)

  return pack('other', '', null, {}, withReply)
}

export function toDate(timestamp) {
  if (timestamp == null) return new Date()
  const value = typeof timestamp === 'object' && typeof timestamp.toNumber === 'function'
    ? timestamp.toNumber()
    : Number(timestamp)
  if (!Number.isFinite(value)) return new Date()
  return new Date(value < 1e12 ? value * 1000 : value)
}

export function jidUser(jid) {
  if (!jid) return ''
  return String(jid).split('@')[0].split(':')[0]
}

export function shouldIgnoreJid(jid) {
  if (!jid) return true
  if (jid === 'status@broadcast' || jid.endsWith('@broadcast')) return true
  if (jid.endsWith('@newsletter')) return true
  return false
}
