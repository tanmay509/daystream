import mongoose from 'mongoose'

const replySchema = new mongoose.Schema(
  {
    senderId: String,
    senderName: String,
    text: String,
  },
  { _id: false },
)

const messageSchema = new mongoose.Schema(
  {
    waMessageId: { type: String, required: true },
    chatId: { type: String, required: true, index: true },
    chatName: { type: String, default: '' },
    senderId: { type: String, default: '' },
    senderName: { type: String, default: '' },
    fromMe: { type: Boolean, default: false },
    messageType: {
      type: String,
      enum: ['text', 'image', 'video', 'gif', 'document', 'audio', 'sticker', 'other'],
      default: 'text',
    },
    text: { type: String, default: '' },
    mediaUrl: { type: String, default: '' },
    mediaPublicId: { type: String, default: '' },
    mediaResourceType: { type: String, default: '' },
    mediaMime: { type: String, default: '' },
    mediaError: { type: String, default: '' },
    fileName: { type: String, default: '' },
    reply: { type: replySchema, default: null },
    timestamp: { type: Date, required: true, index: true },
    source: { type: String, enum: ['live', 'history'], default: 'live' },
  },
  { versionKey: false },
)

messageSchema.index({ chatId: 1, timestamp: -1 })
messageSchema.index({ chatId: 1, waMessageId: 1, fromMe: 1, senderId: 1 }, { unique: true })

const notificationSchema = new mongoose.Schema(
  {
    title: String,
    detail: String,
    when: String,
    chat: String,
    importance: { type: String, enum: ['high', 'medium', 'low'], default: 'medium' },
  },
  { _id: false },
)

const digestSchema = new mongoose.Schema(
  {
    day: { type: String, required: true, unique: true },
    timezone: String,
    ranAt: Date,
    messageCount: Number,
    chatCount: Number,
    summary: { type: String, default: '' },
    notifications: [notificationSchema],
    truncated: { type: Boolean, default: false },
    emailTo: { type: String, default: '' },
    emailSent: { type: Boolean, default: false },
    emailError: { type: String, default: '' },
    error: { type: String, default: '' },
    trigger: { type: String, enum: ['schedule', 'manual'], default: 'schedule' },
  },
  { versionKey: false },
)

const settingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'app' },
    digestEnabled: { type: Boolean, default: true },
    digestTime: { type: String, default: '21:00' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    notifyEmail: { type: String, default: '' },
  },
  { versionKey: false },
)

export const Message = mongoose.model('Message', messageSchema)
export const Digest = mongoose.model('Digest', digestSchema)
export const Settings = mongoose.model('Settings', settingsSchema)
