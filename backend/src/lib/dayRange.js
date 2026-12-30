export function dayKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${map.year}-${map.month}-${map.day}`
}

function timezoneOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const map = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
  const asUtc = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour), Number(map.minute), Number(map.second))
  return asUtc - date.getTime()
}

function zonedTimeToUtc(year, month, day, hour, minute, timeZone) {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0))
  const first = new Date(guess.getTime() - timezoneOffsetMs(guess, timeZone))
  return new Date(guess.getTime() - timezoneOffsetMs(first, timeZone))
}

export function assertTimezone(timeZone) {
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format(new Date())
  } catch {
    throw new Error(`Unknown timezone: ${timeZone}`)
  }
}

/** Inclusive start and exclusive end of a calendar day in `timeZone`. */
export function dayRange(day, timeZone) {
  assertTimezone(timeZone)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) throw new Error('Day must look like YYYY-MM-DD')
  const year = Number(match[1])
  const month = Number(match[2])
  const date = Number(match[3])
  const start = zonedTimeToUtc(year, month, date, 0, 0, timeZone)
  const next = new Date(Date.UTC(year, month - 1, date) + 24 * 60 * 60 * 1000)
  const end = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone)
  return { start, end }
}

export function timeToCron(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim())
  if (!match) throw new Error('Time must look like HH:MM')
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) throw new Error('Time must look like HH:MM')
  return `${minute} ${hour} * * *`
}

export function escapeRegex(value) {
  const special = new Set('.*+?^$' + '{}()|[]' + String.fromCharCode(92))
  return Array.from(String(value), ch => special.has(ch) ? String.fromCharCode(92) + ch : ch).join('')
}
