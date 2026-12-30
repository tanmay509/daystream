import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Icon } from './icons'
import './style.css'

async function api(path, options = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'The server could not complete the request.')
  return body
}
const post = (path, body = {}) => api(path, { method: 'POST', body: JSON.stringify(body) })
const nav = [
  ['overview', 'Overview', 'grid'], ['conversations', 'Conversations', 'chat'],
  ['digests', 'Daily digests', 'file'], ['settings', 'Settings', 'settings'],
]
function currentView() {
  const name = window.location.hash.slice(1)
  return nav.some(([id]) => id === name) ? name : 'overview'
}
function localDate(zone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]))
  return p.year + '-' + p.month + '-' + p.day
}
function dateLabel(value) {
  if (!value) return '—'
  const d = new Date(value.length === 10 ? value + 'T12:00:00' : value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
function timeLabel(value, zone) {
  if (!value) return ''
  try { return new Date(value).toLocaleString(undefined, { timeZone: zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }
  catch { return '' }
}
function errorText(error) { return error?.message || 'Something went wrong.' }

function App() {
  const [view, setView] = useState(currentView)
  const [status, setStatus] = useState(null)
  const [overview, setOverview] = useState(null)
  const [connectionError, setConnectionError] = useState('')
  const [modal, setModal] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(async () => {
    try {
      const s = await api('/status')
      setStatus(s); setConnectionError('')
      if (s.database === 'connected') setOverview(await api('/overview'))
      else setOverview(null)
    } catch (error) { setConnectionError(errorText(error)) }
  }, [])
  useEffect(() => {
    const onHash = () => setView(currentView())
    window.addEventListener('hashchange', onHash)
    void refresh()
    const timer = setInterval(refresh, 7000)
    return () => { window.removeEventListener('hashchange', onHash); clearInterval(timer) }
  }, [refresh])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 6000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!modal) return
    const key = e => { if (e.key === 'Escape' && !busy) setModal('') }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal, busy])
  const go = id => { window.location.hash = id; setView(id) }
  const connected = status?.whatsapp?.connection === 'connected'
  async function connect(reset = false) {
    setBusy(true)
    try {
      await post(reset ? '/whatsapp/reset' : '/whatsapp/connect', reset ? { confirm: true } : {})
      await refresh()
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  async function run(day, send) {
    setBusy(true)
    try {
      const { digest } = await post('/digests/run', { day, send })
      setModal(''); setRevision(n => n + 1)
      setNotice(digest.emailError ? 'Digest saved. Email failed: ' + digest.emailError : 'Digest created' + (digest.emailSent ? ' and emailed.' : '.'))
      go('digests'); await refresh()
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  const zone = status?.settings?.timezone
  const title = nav.find(([id]) => id === view)?.[1]
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Icon name="chat" size={25}/><span>✦</span></div><div><strong>Daystream</strong><small>WhatsApp workspace</small></div></div>
      <div className="side-label">WORKSPACE</div>
      <nav>{nav.map(([id, label, icon]) => <a key={id} href={'#' + id} className={view === id ? 'active' : ''}><Icon name={icon}/><span>{label}</span></a>)}</nav>
      <div className="side-bottom"><div className="side-status"><span className={'dot ' + (connected ? 'online' : '')}/><div><strong>WhatsApp</strong><small>{connected ? 'Connected' : 'Not connected'}</small></div></div>
        <button className="side-link" onClick={() => setModal('pair')}><Icon name="phone" size={17}/>{connected ? 'Connection details' : 'Link a device'}<Icon name="arrow" size={15}/></button>
      </div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><b>/</b><strong>{title}</strong></div><div className="header-actions"><button className="connection-button" onClick={() => setModal('pair')}><Icon name="phone" size={15}/> WhatsApp</button><div className="top-status"><span className={'dot ' + (status?.database === 'connected' ? 'online' : '')}/>{status?.database === 'connected' ? 'Database online' : 'Database offline'}</div></div></header>
      <main>
        {connectionError && <div className="alert">Backend unavailable: {connectionError}</div>}
        {status && status.database !== 'connected' && <div className="alert">MongoDB is unavailable. Check MONGODB_URI in .env and start MongoDB.</div>}
        {view === 'overview' && <Overview status={status} data={overview} zone={zone} connected={connected} pair={() => setModal('pair')} go={go} run={() => setModal('run')}/>}
        {view === 'conversations' && <Conversations zone={zone} available={status?.database === 'connected'}/>}
        {view === 'digests' && <Digests zone={zone} revision={revision} available={status?.database === 'connected'} run={() => setModal('run')}/>}
        {view === 'settings' && <Settings status={status} saved={async () => { await refresh(); setNotice('Settings saved.') }} notify={setNotice}/>}
      </main>
    </div>
    {modal === 'pair' && <Modal title="WhatsApp connection" close={() => setModal('')}>
      <div className="pair-content">
        {status?.whatsapp?.qr ? <><img className="qr" src={status.whatsapp.qr} alt="WhatsApp pairing QR code"/><p>On your phone, open WhatsApp → Linked devices → Link a device, then scan this code.</p></> :
          connected ? <><div className="large-icon"><Icon name="check" size={28}/></div><h3>Device connected</h3><p>{status.whatsapp.user || 'Your WhatsApp account'} is linked and messages are being collected.</p></> :
          <><div className="large-icon"><Icon name="phone" size={28}/></div><h3>Link your WhatsApp</h3><p>{status?.whatsapp?.error || 'Start pairing to display a QR code.'}</p><button className="primary" disabled={busy || status?.database !== 'connected'} onClick={() => connect()}>Start pairing</button></>}
        {(connected || status?.whatsapp?.connection === 'logged_out') && <button className="text-button" disabled={busy} onClick={() => { if (window.confirm('Reset the WhatsApp session and pair again?')) void connect(true) }}>Reset session</button>}
      </div>
    </Modal>}
    {modal === 'run' && <RunModal zone={zone} busy={busy} close={() => setModal('')} run={run}/>}
    {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><Icon name="close" size={16}/></button></div>}
  </div>
}

function Modal({ title, close, children }) {
  return <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) close() }}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close"><Icon name="close"/></button></div>{children}</section></div>
}
function RunModal({ zone, busy, close, run }) {
  const [day, setDay] = useState(() => localDate(zone))
  const [send, setSend] = useState(false)
  return <Modal title="Create a daily digest" close={() => { if (!busy) close() }}><form onSubmit={e => { e.preventDefault(); void run(day, send) }}>
    <p className="muted">Analyze the stored conversations for a calendar day in {zone || 'UTC'}.</p>
    <label>Digest date<input type="date" required value={day} onChange={e => setDay(e.target.value)}/></label>
    <label className="check-label"><input type="checkbox" checked={send} onChange={e => setSend(e.target.checked)}/> Email this digest to my configured address</label>
    <button className="primary" disabled={busy}>{busy ? 'Analyzing conversations…' : 'Create digest'}</button>
  </form></Modal>
}

function Heading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}
function Overview({ status, data, zone, connected, pair, go, run }) {
  const latest = data?.latestDigest
  const settings = status?.settings
  return <>
    <Heading eyebrow="YOUR WORKSPACE" title="Daily overview" description="A clear view of your conversations and what needs your attention."/>
    <section className="hero">
      <div className="hero-copy"><div className="hero-tag"><Icon name="spark" size={15}/> DAILY INTELLIGENCE</div>
        <h2>Your chats, made actionable.</h2><p>Turn your WhatsApp conversations into a focused daily brief of deadlines, meetings and important updates.</p>
        <button className="hero-button" onClick={connected ? () => go('conversations') : pair}>{connected ? 'Explore conversations' : 'Connect WhatsApp'} <Icon name="arrow" size={17}/></button>
      </div>
      <div className="hero-art" aria-hidden="true"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-orbit orbit-three"/>
        <div className="art-card art-back"><span/><span/></div><div className="art-card art-front"><div className="art-icon"><Icon name="spark" size={23}/></div><i/><i/><i/></div><div className="art-star">✦</div></div>
    </section>
    <div className="section-heading"><div><div className="eyebrow">AT A GLANCE</div><h2>Workspace activity</h2></div><span className="date-chip"><Icon name="clock" size={15}/>{dateLabel(data?.day || localDate(zone))}</span></div>
    <div className="metrics">
      <Metric icon="chat" tone="mint" label="Messages today" value={data?.todayMessages} note="Across your chats"/>
      <Metric icon="layers" tone="blue" label="Conversations" value={data?.chatCount} note="Stored in your workspace"/>
      <Metric icon="file" tone="amber" label="Total messages" value={data?.totalMessages} note="In your message archive"/>
    </div>
    <div className="lower-grid">
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">MESSAGE ARCHIVE</div><h2>Recent messages</h2></div><button className="subtle-link" onClick={() => go('conversations')}>View all <Icon name="arrow" size={16}/></button></div>
        {data?.recent?.length ? <div className="message-list">{data.recent.map(m => <MessageRow key={m._id} message={m} zone={zone}/>)}</div> :
          <Empty icon="chat" title="No messages yet" text="Once your device is linked, available chat history and new messages will appear here."/>}
      </section>
      <section className="panel digest-panel"><div className="panel-heading"><div><div className="eyebrow">DAILY BRIEF</div><h2>Digest status</h2></div><div className="small-icon amber"><Icon name="spark" size={18}/></div></div>
        <div className="schedule-line"><div className="small-icon mint"><Icon name="clock" size={19}/></div><div><strong>{settings?.digestEnabled ? 'Scheduled daily' : 'Schedule paused'}</strong><small>{settings?.digestEnabled ? settings.digestTime + ' · ' + settings.timezone : 'Manage your schedule in Settings'}</small></div></div>
        <div className="digest-preview"><span>LAST DIGEST</span><strong>{latest ? dateLabel(latest.day) : 'No digest yet'}</strong><p>{latest ? latest.summary : 'Create a digest when you are ready, or wait for the daily schedule.'}</p></div>
        {status?.digest?.lastError && <div className="alert">{status.digest.lastError}</div>}
        {latest?.emailError && <div className="alert">Email failed: {latest.emailError}</div>}
        <button className="outline wide" disabled={status?.database !== 'connected'} onClick={run}><Icon name="spark" size={16}/> Create digest</button>
      </section>
    </div>
  </>
}
function Metric({ icon, tone, label, value, note }) {
  return <div className="metric"><div className={'small-icon ' + tone}><Icon name={icon} size={21}/></div><div className="metric-label">{label}</div><strong>{value == null ? '—' : value.toLocaleString()}</strong><small>{note}</small></div>
}
function Empty({ icon, title, text }) {
  return <div className="empty"><div className="empty-icon"><Icon name={icon} size={25}/></div><strong>{title}</strong><p>{text}</p></div>
}
function MessageRow({ message: m, zone }) {
  return <div className="message-row"><div className="avatar">{(m.chatName || m.senderName || '?').slice(0, 1).toUpperCase()}</div><div className="message-body"><div className="message-meta"><strong>{m.chatName || m.chatId}</strong><time>{timeLabel(m.timestamp, zone)}</time></div><p><b>{m.senderName || 'Unknown'}:</b> {m.text || '[' + m.messageType + ']'}</p></div></div>
}

function Conversations({ zone, available }) {
  const [chats, setChats] = useState([])
  const [chat, setChat] = useState('')
  const [day, setDay] = useState('')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!available) return
    let active = true
    api('/chats').then(r => { if (active) setChats(r.chats) }).catch(e => { if (active) setError(errorText(e)) })
    return () => { active = false }
  }, [available])
  useEffect(() => {
    if (!available) return
    let active = true
    const params = new URLSearchParams({ page: String(page) })
    if (chat) params.set('chat', chat)
    if (day) params.set('day', day)
    if (search) params.set('q', search)
    setError(''); setResult(null)
    api('/messages?' + params).then(r => { if (active) setResult(r) }).catch(e => { if (active) setError(errorText(e)) })
    return () => { active = false }
  }, [available, chat, day, search, page])
  return <>
    <Heading eyebrow="MESSAGE ARCHIVE" title="Conversations" description="Browse and search the messages stored from your linked device."/>
    <section className="panel archive">
      <form className="filters" onSubmit={e => { e.preventDefault(); setSearch(query.trim()); setPage(1) }}>
        <div className="search-field"><Icon name="search" size={18}/><input aria-label="Search messages" placeholder="Search message text" value={query} onChange={e => setQuery(e.target.value)}/></div>
        <select aria-label="Filter by conversation" value={chat} onChange={e => { setChat(e.target.value); setPage(1) }}><option value="">All conversations</option>{chats.map(c => <option key={c._id} value={c._id}>{c.name || c._id}</option>)}</select>
        <input aria-label="Filter by date" type="date" value={day} onChange={e => { setDay(e.target.value); setPage(1) }}/>
        <button className="outline">Search</button>
      </form>
      {error && <div className="alert">{error}</div>}
      {result?.messages?.length ? <div className="archive-list">{result.messages.map(m => <div className="archive-item" key={m._id}><MessageRow message={m} zone={zone}/>
        {m.reply?.text && <div className="reply">Reply to: {m.reply.text}</div>}
        {m.mediaUrl && <a className="media-link" href={m.mediaUrl} target="_blank" rel="noreferrer">Open {m.fileName || m.messageType} ↗</a>}
        {m.mediaError && <small className="muted">{m.mediaError}</small>}
      </div>)}</div> : <Empty icon="chat" title={result ? 'No matching messages' : 'Message archive'} text={result ? 'Try a different filter or link your WhatsApp device.' : 'Messages will appear when the database is connected.'}/>}
      {result && <div className="pagination"><span>{result.total.toLocaleString()} messages · Page {result.page} of {result.pages}</span><div><button className="outline" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><button className="outline" disabled={page >= result.pages} onClick={() => setPage(p => p + 1)}>Next</button></div></div>}
    </section>
  </>
}

function Digests({ revision, available, run }) {
  const [digests, setDigests] = useState([])
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!available) return
    let active = true
    api('/digests').then(r => {
      if (active) { setDigests(r.digests); setSelected(r.digests[0]?.day || '') }
    }).catch(e => { if (active) setError(errorText(e)) })
    return () => { active = false }
  }, [available, revision])
  const item = digests.find(d => d.day === selected)
  return <>
    <Heading eyebrow="DAILY INTELLIGENCE" title="Daily digests" description="Review the briefs and important updates extracted from your chats." action={<button className="primary" disabled={!available} onClick={run}><Icon name="spark" size={17}/> Create digest</button>}/>
    {error && <div className="alert">{error}</div>}
    {digests.length ? <div className="digest-layout"><section className="panel digest-list"><div className="eyebrow">HISTORY</div><h2>Saved briefs</h2>
      {digests.map(d => <button key={d.day} className={'digest-choice ' + (selected === d.day ? 'chosen' : '')} onClick={() => setSelected(d.day)}><Icon name="file" size={18}/><span><strong>{dateLabel(d.day)}</strong><small>{d.messageCount} messages</small></span></button>)}
    </section><section className="panel brief"><div className="eyebrow">DAILY BRIEF</div><h2>{dateLabel(item?.day)}</h2>
      <p className="muted">{item?.chatCount} conversations · {item?.messageCount} messages · {item?.timezone}</p>
      <p className="brief-summary">{item?.summary}</p>
      <div className="eyebrow">IMPORTANT UPDATES</div>
      {item?.notifications?.length ? item.notifications.map((n, i) => <div className="notification" key={i}><span className={'priority ' + n.importance}>{n.importance}</span><h3>{n.title}</h3><p>{n.detail}</p><small>{[n.when, n.chat].filter(Boolean).join(' · ')}</small></div>) : <p className="muted">No important updates were identified.</p>}
      <div className="delivery"><Icon name="mail" size={17}/> {item?.emailSent ? 'Email sent to ' + item.emailTo : item?.emailError ? 'Email failed: ' + item.emailError : 'Email not sent'}</div>
    </section></div> : <section className="panel"><Empty icon="file" title="No daily briefs yet" text="Create a digest or enable the daily schedule in Settings."/></section>}
  </>
}

function Settings({ status, saved, notify }) {
  if (!status?.settings) return <><Heading eyebrow="WORKSPACE" title="Settings" description="Manage your digest schedule and integrations."/><section className="panel"><Empty icon="settings" title="Settings unavailable" text="Connect MongoDB to manage your settings."/></section></>
  return <SettingsForm initial={status.settings} configured={status.configured} saved={saved} notify={notify}/>
}
function SettingsForm({ initial, configured, saved, notify }) {
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const change = (key, value) => setForm(f => ({ ...f, [key]: value }))
  async function submit(e) {
    e.preventDefault(); setBusy(true)
    try {
      const r = await api('/settings', { method: 'PUT', body: JSON.stringify(form) })
      setForm(r.settings); await saved()
    } catch (error) { notify(errorText(error)) }
    finally { setBusy(false) }
  }
  return <>
    <Heading eyebrow="WORKSPACE" title="Settings" description="Choose when your daily brief runs and where it is delivered."/>
    <div className="settings-grid"><section className="panel"><div className="eyebrow">SCHEDULE</div><h2>Daily delivery</h2>
      <form className="settings-form" onSubmit={submit}>
        <label className="check-label"><input type="checkbox" checked={Boolean(form.digestEnabled)} onChange={e => change('digestEnabled', e.target.checked)}/> Enable daily digest</label>
        <label>Run time<input type="time" required value={form.digestTime || ''} onChange={e => change('digestTime', e.target.value)}/></label>
        <label>Timezone<input required value={form.timezone || ''} placeholder="Asia/Kolkata" onChange={e => change('timezone', e.target.value)}/><small>Use an IANA timezone, such as Asia/Kolkata or Europe/London.</small></label>
        <label>Notification email<input type="email" value={form.notifyEmail || ''} placeholder="you@example.com" onChange={e => change('notifyEmail', e.target.value)}/></label>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
      </form>
    </section><section className="panel"><div className="eyebrow">INTEGRATIONS</div><h2>Service configuration</h2>
      <p className="muted">Credentials are managed in the project’s .env file. Restart the services after changing them.</p>
      {[['LLM provider', configured?.llm], ['Cloudinary media', configured?.cloudinary], ['Notification address', Boolean(initial.notifyEmail)]].map(([label, ready]) => <div className="integration" key={label}><strong>{label}</strong><span className={'badge ' + (ready ? 'ready' : '')}>{ready ? 'Configured' : 'Needs setup'}</span></div>)}
    </section></div>
  </>
}

createRoot(document.getElementById('root')).render(<App/>)
