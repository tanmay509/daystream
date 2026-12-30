import { config } from '../config.js'

export async function sendEmail({ to, subject, text, html }) {
  const response = await fetch(`${config.emailServiceUrl}/send`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-key': config.internalKey,
    },
    body: JSON.stringify({ to, subject, text, html }),
    signal: AbortSignal.timeout(60_000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload.error || `Email service returned ${response.status}`)
  }
  return payload
}
