import express from 'express'
import dotenv from 'dotenv'
import nodemailer from 'nodemailer'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { timingSafeEqual } from 'node:crypto'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
dotenv.config({ path: path.join(root, '.env') })
const port = Number(process.env.EMAIL_PORT || 4001)
const key = process.env.INTERNAL_API_KEY || ''
const app = express()
app.disable('x-powered-by')
app.use((req, res, next) => {
  if (req.headers.origin) return res.status(403).json({ error: 'Browser access is not allowed.' })
  const supplied = Buffer.from(String(req.headers['x-internal-key'] || ''))
  const expected = Buffer.from(key)
  if (!key || key === 'change-me' || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'Set a shared INTERNAL_API_KEY and use it for email requests.' })
  }
  next()
})
app.use(express.json({ limit: '256kb' }))
let transport
function mailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) throw new Error('Set SMTP_HOST and SMTP_FROM in .env.')
  if (!transport) {
    const user = process.env.SMTP_USER
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
      auth: user ? { user, pass: process.env.SMTP_PASS || '' } : undefined,
      connectionTimeout: 15000, socketTimeout: 30000,
    })
  }
  return transport
}
app.post('/send', async (req, res) => {
  const { to, subject, text, html } = req.body || {}
  if (typeof to !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to) ||
      typeof subject !== 'string' || /[\r\n]/.test(subject) || typeof text !== 'string') {
    return res.status(400).json({ error: 'A single email address, subject and text are required.' })
  }
  try {
    await mailer().sendMail({ from: process.env.SMTP_FROM, to, subject, text, html })
    res.json({ sent: true })
  } catch (error) {
    console.error('Email delivery failed:', error.message)
    if (error.responseCode === 534 || /application-specific password required/i.test(error.message)) {
      return res.status(502).json({
        error: 'Gmail requires an App Password for the SMTP_USER account. Generate a new App Password for that account, update SMTP_PASS in .env, and restart the email service.',
      })
    }
    res.status(502).json({ error: error.message || 'Email delivery failed.' })
  }
})
app.use((error, req, res, next) => res.status(400).json({ error: 'Invalid request.' }))
app.listen(port, '127.0.0.1', () => console.log('Email service listening on 127.0.0.1:' + port))
