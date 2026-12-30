import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const srcDir = path.dirname(fileURLToPath(import.meta.url))
export const backendRoot = path.resolve(srcDir, '..')
export const projectRoot = path.resolve(backendRoot, '..')

dotenv.config({ path: path.join(projectRoot, '.env') })

function bool(value, fallback) {
  if (value == null || value === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase())
}

function int(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

export const config = {
  port: int(process.env.PORT, 4000),
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  internalKey: process.env.INTERNAL_API_KEY || 'change-me',
  mongoUri: process.env.MONGODB_URI || '',
  sessionPath: path.resolve(backendRoot, process.env.SESSION_PATH || './data/session'),
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  historyMediaDays: Math.max(0, int(process.env.HISTORY_MEDIA_DAYS, 2)),
  llm: {
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    apiKey: process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
  },
  digestEnabled: bool(process.env.DIGEST_ENABLED, true),
  digestTime: process.env.DIGEST_TIME || '21:00',
  timezone: process.env.TIMEZONE || 'Asia/Kolkata',
  notifyEmail: process.env.NOTIFY_EMAIL || '',
  emailServiceUrl: (process.env.EMAIL_SERVICE_URL || 'http://127.0.0.1:4001').replace(/\/$/, ''),
  maxDigestMessages: 500,
  maxTranscriptChars: 100_000,
  maxTranscriptBytes: (process.env.LLM_BASE_URL || '').includes('api.groq.com') ? 4800 : 100_000,
}

export function cloudinaryReady() {
  const c = config.cloudinary
  return Boolean(c.cloudName && c.apiKey && c.apiSecret)
}

export function llmReady() {
  return Boolean(config.llm.apiKey && config.llm.model && config.llm.baseUrl)
}
