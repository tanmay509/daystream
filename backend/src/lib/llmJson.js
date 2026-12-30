const IMPORTANCE = new Set(['high', 'medium', 'low'])

export function parseModelJson(raw) {
  let text = String(raw || '').trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('The model did not return JSON')
  }
  const parsed = JSON.parse(text.slice(start, end + 1))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The model did not return a JSON object')
  }
  const notifications = Array.isArray(parsed.notifications)
    ? parsed.notifications.map(normalizeNotification).filter((item) => item.title || item.detail)
    : []
  return {
    summary: String(parsed.summary || '').slice(0, 4000),
    notifications,
  }
}

function normalizeNotification(item) {
  const source = item && typeof item === 'object' ? item : {}
  const importance = IMPORTANCE.has(source.importance) ? source.importance : 'medium'
  return {
    title: String(source.title || 'Notice').slice(0, 200),
    detail: String(source.detail || '').slice(0, 2000),
    when: source.when ? String(source.when).slice(0, 200) : '',
    chat: String(source.chat || source.sourceChat || '').slice(0, 200),
    importance,
  }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
