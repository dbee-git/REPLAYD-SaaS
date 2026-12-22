import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { supabase, supabaseEnabled, getAccessToken, signOut } from './supabase.js'

// REPLAYD SaaS — original REPLAYD design system + views, cloud-wired.
// Detection is a rules-based candidate ranker (audio surge + visual cuts);
// the creator reviews every moment before export. No fake AI claims.

const API = import.meta.env.VITE_API_URL || ''
async function api(path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getAccessToken()}`, ...(opts.headers || {}) },
  })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
  return r.json()
}
async function apiBlob(path) {
  const r = await fetch(API + path, { headers: { Authorization: `Bearer ${await getAccessToken()}` } })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
  return r.blob()
}
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const parseTime = (t) => {
  const m = String(t).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/)
  if (!m) return NaN
  return (Number(m[1] || 0) * 60) + Number(m[2])
}
const LAYOUTS = [
  ['Portrait 9:16 \u2014 keep full frame', '9:16 \u2014 full frame + padding'],
  ['Portrait 9:16 \u2014 center crop', '9:16 \u2014 center crop'],
  ['Original aspect ratio', 'Original aspect ratio'],
]

function Brand({ onClick }) {
  return (
    <a className="brand" href="#" onClick={(e) => { e.preventDefault(); onClick() }} aria-label="REPLAYD home">
      <span className="brand-mark">R<span className="slash" /></span>
      <span>REPLAYD<span className="brand-dot">.</span></span>
    </a>
  )
}

function Header({ view, go, authed, onLogout }) {
  const nav = (v) => (e) => { e.preventDefault(); go(v) }
  const jump = (id) => (e) => {
    e.preventDefault(); go('landing')
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 60)
  }
  return (
    <>
      <header className="site-header">
        <Brand onClick={() => go('landing')} />
        <nav className="desktop-nav" aria-label="Main navigation">
          <a href="#features" onClick={jump('features')}>Features</a>
          <a href="#workflow" onClick={jump('workflow')}>How it works</a>
          <button className="nav-as-link" onClick={() => go('analytics')}>Analytics</button>
          <button className="nav-as-link" onClick={() => go('campaigns')}>Campaigns</button>
          <button className="nav-as-link" onClick={() => go('library')}>My library</button>
        </nav>
        <div className="header-actions">
          <span className="local-pill"><span className="status-dot" /> PRIVATE WORKSPACE</span>
          {authed
            ? <button className="btn btn-ghost btn-sm" onClick={onLogout}>Log out</button>
            : <button className="btn btn-ghost btn-sm" onClick={() => go('auth')}>Log in</button>}
          <button className="btn btn-primary btn-sm" onClick={() => go('studio')}>Launch Studio <span aria-hidden="true">↗</span></button>
        </div>
      </header>
      <nav className="mobile-workspace-nav" aria-label="Mobile creator navigation">
        {['studio', 'analytics', 'campaigns', 'library'].map((v) => (
          <button key={v} onClick={() => go(v)} style={view === v ? { borderColor: 'var(--lime)', color: 'var(--lime)' } : undefined}>
            {v[0].toUpperCase() + v.slice(1)}
          </button>
        ))}
      </nav>
    </>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="page-width footer-inner">
        <div className="footer-brand">
          <span className="brand-mark">R<span className="slash" /></span>
          <strong>REPLAYD.</strong><span>BUILT FOR THE BEAUTIFUL GAME.</span>
        </div>
        <div className="footer-right"><span>PRIVATE WORKSPACE / NO MANDATORY API KEYS</span><span>© 2026 REPLAYD</span></div>
      </div>
    </footer>
  )
}

const WAVE = [15, 31, 57, 25, 72, 20, 38, 93, 46, 24, 59, 36, 64, 22, 80, 30, 48, 25, 57, 20, 73, 33, 40, 17, 50, 32, 85, 20]

function Landing({ go }) {
  return (
    <div>
      <section className="hero page-width" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-pulse" /> THE FOOTBALL CREATOR WORKSPACE <span className="eyebrow-end">/ 01</span></div>
          <h1>DON'T JUST<br />WATCH THE <em>GAME.</em><br /><span className="stroke-text">OWN THE</span> <span className="lime">MOMENT.</span></h1>
          <p className="hero-summary">Find standout football moments, shape the perfect clip and learn from what you publish. One creator-first workspace in your private cloud account. No mandatory API keys.</p>
          <div className="hero-buttons">
            <button className="btn btn-primary" onClick={() => go('studio')}>Open Creator Studio <span aria-hidden="true">↗</span></button>
            <a className="btn btn-ghost" href="#workflow" onClick={(e) => { e.preventDefault(); document.getElementById('workflow')?.scrollIntoView({ behavior: 'smooth' }) }}><span className="play-glyph">▶</span> See how it works</a>
          </div>
          <div className="hero-trust"><span>◈ PRIVATE WORKSPACE</span><span>✦ HUMAN-IN-CONTROL</span><span>⌁ REAL METRICS</span></div>
          <div className="proof-strip">
            <div className="proof-stat"><strong>80M+</strong><small>VIEWS GENERATED</small></div>
            <div className="proof-stat"><strong>$2,000+</strong><small>CAMPAIGN EARNINGS</small></div>
            <div className="proof-stat"><strong>644+</strong><small>CLIPS PUBLISHED</small></div>
            <div className="proof-stat"><strong>₹0</strong><small>TO START</small></div>
          </div>
        </div>
        <div className="hero-art">
          <div className="hero-topline"><span>ANALYZE / TRIM / EXPORT</span><span>EST. 2026</span></div>
          <div className="pitch-visual" aria-label="Stylized football field with a detected-moment timeline">
            <svg viewBox="0 0 640 440" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Football pitch illustration">
              <defs>
                <linearGradient id="fieldFade" x1="0" x2="1" y1="1" y2="0"><stop stopColor="#09231b" /><stop offset="1" stopColor="#142c1a" /></linearGradient>
                <radialGradient id="fieldLight"><stop stopColor="#8eff43" stopOpacity=".24" /><stop offset="1" stopColor="#8eff43" stopOpacity="0" /></radialGradient>
              </defs>
              <rect width="640" height="440" fill="url(#fieldFade)" /><path d="M0 0h640v440H0z" fill="url(#fieldLight)" />
              <g stroke="#acffa2" strokeOpacity=".35" fill="none" strokeWidth="1.5" transform="rotate(-11 320 220)">
                <rect x="40" y="42" width="560" height="356" /><path d="M320 42v356" /><circle cx="320" cy="220" r="58" />
                <circle cx="320" cy="220" r="3" fill="#acffa2" /><rect x="40" y="119" width="97" height="200" />
                <rect x="503" y="119" width="97" height="200" /><rect x="40" y="168" width="41" height="104" />
                <rect x="559" y="168" width="41" height="104" /><path d="M136 183 Q170 220 136 257 M504 183 Q470 220 504 257" />
              </g>
              <g transform="translate(325 197)"><circle r="70" fill="#afff42" opacity=".075" /><circle r="43" fill="#afff42" opacity=".12" /><circle r="10" fill="#a6ff35" /><circle r="22" fill="none" stroke="#adff52" strokeOpacity=".7" /><path d="M0 -32v-24 M0 32v24 M-32 0h-24 M32 0h24" stroke="#acff62" strokeWidth="2" /></g>
              <g fill="#ff4b9b"><circle cx="211" cy="136" r="7" /><circle cx="479" cy="294" r="7" /><circle cx="190" cy="329" r="6" /></g>
              <g fill="#f0de55"><circle cx="443" cy="142" r="7" /></g>
            </svg>
            <div className="field-overlay top"><span className="mini-bracket">LIVE SIGNAL / 001</span><span className="live-faux"><i /> VISUAL SYSTEM</span></div>
            <div className="field-overlay bottom"><span>00:52:14</span><span className="field-score">AUDIO <strong>+</strong> VISUAL</span></div>
          </div>
          <div className="mock-wave">
            <div className="mock-top"><span>HIGHLIGHT SIGNAL</span><span>KEY MOMENTS</span></div>
            <div className="wave-bars" aria-hidden="true">{WAVE.map((h, i) => <span key={i} style={{ '--h': `${h}%` }} />)}</div>
            <div className="wave-markers"><span>00:00</span><span className="pink">↑ CANDIDATE</span><span>90:00</span></div>
          </div>
          <div className="hero-art-footer"><span>CREATOR ASSISTANCE, NOT AUTOPILOT.</span><span>↗</span></div>
        </div>
      </section>

      <section className="ticker" aria-label="Product capabilities">
        <div className="ticker-content"><span>SPOT THE ENERGY</span><b>✳</b><span>BUILD THE EDIT</span><b>✳</b><span>READ THE DATA</span><b>✳</b><span>REPEAT WHAT WORKS</span><b>✳</b></div>
      </section>

      <section className="section page-width" id="features">
        <div className="section-heading">
          <div><div className="eyebrow compact">/ CAPABILITIES</div><h2>BUILT FOR THE<br /><span className="lime">NEXT REPLAY.</span></h2></div>
          <p>Everything you need to go from raw footage to a stronger edit—without an expensive platform stack.</p>
        </div>
        <div className="feature-grid">
          <article className="feature-card featured"><span className="feature-index">01 / DISCOVER</span><div className="feature-icon lime">◎</div><h3>Moment discovery.</h3><p>Audio surges and visual-cut signals surface promising timestamps. You decide what deserves the spotlight.</p><div className="feature-bottom"><span>RULES-BASED RANKER</span><b>↗</b></div></article>
          <article className="feature-card"><span className="feature-index">02 / CREATE</span><div className="feature-icon pink">✂</div><h3>Clip studio.</h3><p>Set precise boundaries, preview the source and export in landscape or creator-friendly 9:16 formats.</p><div className="feature-bottom"><span>FFMPEG ENGINE</span><b>↗</b></div></article>
          <article className="feature-card"><span className="feature-index">03 / ANALYZE</span><div className="feature-icon yellow">▥</div><h3>Content intelligence.</h3><p>Track your published posts and compare what connects, from your own recorded metrics. No fabricated numbers.</p><div className="feature-bottom"><span>NO API KEYS</span><b>↗</b></div></article>
          <article className="feature-card"><span className="feature-index">04 / EARN</span><div className="feature-icon pink">＄</div><h3>Campaign control.</h3><p>Manage paid logo and music placements and track views per campaign in your private ledger.</p><div className="feature-bottom"><span>CREATOR BUSINESS</span><b>↗</b></div></article>
        </div>
      </section>

      <section className="section workflow page-width" id="workflow">
        <div className="eyebrow compact">/ THE PROCESS</div>
        <h2>THREE MOVES.<br /><span className="stroke-text">ONE WORKFLOW.</span></h2>
        <div className="step-grid">
          <div className="step"><div className="step-number">01</div><h3>DROP THE FOOTAGE</h3><p>Start with a clip you have permission to edit. Upload it to your private workspace and confirm the source.</p></div>
          <div className="step"><div className="step-number pink">02</div><h3>FIND YOUR MOMENT</h3><p>Review ranked candidates and their evidence, adjust start/end times and choose your frame.</p></div>
          <div className="step"><div className="step-number">03</div><h3>EXPORT &amp; LEARN</h3><p>Download an MP4, then return with your published post metrics to identify patterns.</p></div>
        </div>
      </section>

      <section className="page-width bottom-cta">
        <div><div className="eyebrow compact">/ READY TO CREATE?</div><h2>MAKE THE<br /><span className="lime">NEXT ONE COUNT.</span></h2><p>Real clips. Real data. Your creative judgment.</p></div>
        <button className="btn btn-primary" onClick={() => go('studio')}>Launch Studio <span>↗</span></button>
      </section>
    </div>
  )
}

function Auth({ done }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [mode, setMode] = useState('login'); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      if (supabaseEnabled) {
        const fn = mode === 'login' ? 'signInWithPassword' : 'signUp'
        const { data, error } = await supabase.auth[fn]({ email, password })
        if (error) throw error
        if (!data.session) { setErr('Check your email to confirm your account, then log in.'); setMode('login'); return }
      } else {
        const r = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify({ email, password }) })
        localStorage.setItem('replayd_token', r.token)
      }
      done()
    } catch (e) {
      const m = e.message || 'Something went wrong'
      if (/rate limit|too many|security purposes/i.test(m)) setErr('Too many attempts just now — wait about a minute, then log in. Your account may already be created.')
      else if (/already registered|already exists/i.test(m)) { setErr('That email already has an account — log in instead.'); setMode('login') }
      else if (/confirm/i.test(m)) setErr('Confirm your email from the link we sent, then log in.')
      else setErr(m)
    } finally { setBusy(false) }
  }
  return (
    <main className="auth-wrap">
      <div className="panel auth-panel">
        <div className="eyebrow compact">/ WORKSPACE <span className="accent-divider">›</span> {mode === 'login' ? 'LOG IN' : 'CREATE ACCOUNT'}</div>
        <h1>{mode === 'login' ? <>WELCOME <span className="lime">BACK.</span></> : <>JOIN THE <span className="lime">STUDIO.</span></>}</h1>
        <p className="hint">Your footage, clips and campaign records stay private to your account. Uploads auto-delete after 24 hours.</p>
        {err && <div className="auth-error">{err}</div>}
        <div className="form-field"><label>EMAIL</label><input placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
        <div className="form-field"><label>PASSWORD</label><input type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onKeyDown={(e) => e.key === 'Enter' && submit()} /></div>
        <button className="btn btn-primary btn-full" onClick={submit} disabled={busy || !email || !password}>
          {busy ? 'Working…' : mode === 'login' ? 'Log in ↗' : 'Create free account ↗'}
        </button>
        <button className="btn btn-ghost btn-full auth-switch" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setErr('') }}>
          {mode === 'login' ? 'No account? Sign up free' : 'Have an account? Log in'}
        </button>
      </div>
    </main>
  )
}

function Studio({ data, refresh, go }) {
  const { videos, clips, usage } = data
  const [selectedId, setSelectedId] = useState(null)
  const [cands, setCands] = useState([])
  const [activeCand, setActiveCand] = useState(null)
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('')
  const [sensitivity, setSensitivity] = useState(0.25)
  const [footageType, setFootageType] = useState(() => localStorage.getItem('replayd_footage_type') || 'compilation')
  const [maxSuggestions, setMaxSuggestions] = useState(10)
  const [startText, setStartText] = useState('00:00'); const [endText, setEndText] = useState('00:30')
  const [layout, setLayout] = useState(LAYOUTS[0][0])
  const [rendering, setRendering] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [drag, setDrag] = useState(false)
  const playerRef = useRef(null)

  const selected = videos.find((v) => v.id === selectedId) || null
  const shown = useMemo(
    () => cands.filter((c) => c.fused_score >= sensitivity).slice(0, maxSuggestions),
    [cands, sensitivity, maxSuggestions])

  const openVideo = useCallback(async (vid) => {
    setSelectedId(vid); setActiveCand(null); setErr('')
    try {
      const r = await api(`/api/videos/${vid}/candidates`)
      setCands(r.candidates)
    } catch (e) { setErr(e.message) }
  }, [])

  // source preview (owner-only blob; auth header required)
  useEffect(() => {
    let url = ''
    setPreviewUrl('')
    if (selected && selected.status === 'ready') {
      apiBlob(`/api/videos/${selected.id}/download`)
        .then((b) => { url = URL.createObjectURL(b); setPreviewUrl(url) })
        .catch(() => {})
    }
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [selectedId, selected?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const pickCandidate = (c) => {
    setActiveCand(c)
    setStartText(fmt(c.start)); setEndText(fmt(c.end))
    if (playerRef.current) { playerRef.current.currentTime = c.start; playerRef.current.play().catch(() => {}) }
  }

  const uploadFile = async (file) => {
    if (!file) return
    setErr(''); setMsg(`Uploading ${file.name}…`)
    const fd = new FormData(); fd.append('file', file)
    try {
      const r = await fetch(API + '/api/videos', {
        method: 'POST', body: fd,
        headers: { Authorization: `Bearer ${await getAccessToken()}` },
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
      const body = await r.json()
      setMsg('Analyzing moments — audio surges + visual cuts. Candidates appear when ready.')
      await refresh()
      setSelectedId(body.id)
    } catch (e) { setErr(e.message); setMsg('') }
  }

  // poll while anything is processing; auto-open candidates when ready
  useEffect(() => {
    if (!videos.some((v) => v.status === 'processing')) return
    const t = setInterval(refresh, 3000)
    return () => clearInterval(t)
  }, [videos, refresh])
  useEffect(() => {
    if (selected && selected.status === 'ready' && !cands.length) openVideo(selected.id)
    if (selected && selected.status === 'error') setErr(selected.error || 'Analysis failed for this video.')
  }, [selected?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const render = async () => {
    if (!selected) return
    const start = parseTime(startText); const end = parseTime(endText)
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) { setErr('Use MM:SS times with end after start (example: 01:30).'); return }
    setRendering(true); setErr(''); setMsg('Rendering clip…')
    try {
      const unchanged = activeCand && Math.abs(activeCand.start - start) < 0.01 && Math.abs(activeCand.end - end) < 0.01
      const clip = unchanged
        ? await api('/api/clips/export', { method: 'POST', body: JSON.stringify({ candidate_id: activeCand.id, layout }) })
        : await api('/api/clips/manual', { method: 'POST', body: JSON.stringify({ video_id: selected.id, start, end, layout }) })
      const blob = await apiBlob(clip.download)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = 'replayd-clip.mp4'; a.click()
      setMsg('Clip rendered and downloaded. It is also in your library.')
      await refresh()
    } catch (e) { setErr(e.message); setMsg('') } finally { setRendering(false) }
  }

  const downloadClip = async (clip) => {
    try {
      const blob = await apiBlob(`/api/clips/${clip.id}/download`)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = 'replayd-clip.mp4'; a.click()
    } catch (e) { setErr(e.message) }
  }

  // signal/timeline: 56 bins over the source duration, height = best score
  const bins = useMemo(() => {
    const out = new Array(56).fill(0.06)
    if (!selected?.duration) return out
    for (const c of cands) {
      const i = Math.min(55, Math.floor((c.timestamp / selected.duration) * 56))
      out[i] = Math.max(out[i], Math.min(1, c.fused_score))
    }
    return out
  }, [cands, selected])

  const lastClip = clips[0]

  return (
    <section className="app-view" aria-label="REPLAYD creator studio">
      <div className="app-head page-width">
        <div>
          <div className="eyebrow compact">/ WORKSPACE <span className="accent-divider">›</span> STUDIO</div>
          <h1>THE <span className="lime">CUTTING ROOM.</span></h1>
          <p>Bring the footage. We'll help find the moment.</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => go('library')}>View library ↗</button>
      </div>
      <div className="page-width">
        {msg && <div className="app-msg">{msg}</div>}
        {err && <div className="app-msg error">{err}</div>}
      </div>
      <div className="studio-layout page-width">
        <aside className="side-stack">
          <div className="panel upload-panel">
            <div className="panel-title"><span className="step-chip">01</span><span>SOURCE FOOTAGE</span></div>
            <label className={`drop-zone${drag ? ' dragover' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); uploadFile(e.dataTransfer.files[0]) }}>
              <input type="file" accept="video/mp4,video/quicktime,video/x-matroska,video/webm,.mkv,.mov" hidden
                onChange={(e) => uploadFile(e.target.files[0])} />
              <span className="upload-icon">↥</span>
              <strong>Drop a match clip</strong>
              <small>or click to browse files</small>
              <span className="upload-details">MP4 / MOV / MKV / WEBM · UP TO 350MB</span>
            </label>
            <div className="hint">Up to 20 minutes per source. Uploads go to your private workspace and auto-delete after 24 hours.</div>
            {usage && <div className="usage-line">{usage.videos}/{usage.max_videos} VIDEOS · {(usage.total_bytes / 1048576).toFixed(1)}MB / {(usage.max_total_bytes / 1048576).toFixed(0)}MB USED</div>}
          </div>

          <div className="panel">
            <div className="panel-title"><span className="step-chip">↗</span><span>YOUR SOURCES</span></div>
            {!videos.length && <div className="empty-mini">No footage yet. Upload a match clip to start.</div>}
            {videos.map((v) => (
              <button key={v.id} className={`source-row${v.id === selectedId ? ' active' : ''}`}
                onClick={() => openVideo(v.id)} disabled={v.status === 'processing'}>
                <span className="grow"><strong>{v.filename}</strong>
                  <small>{v.status}{v.duration ? ` · ${fmt(v.duration)}` : ''}{v.error ? ` · ${v.error}` : ''}</small></span>
                <span className="status-tag green">{v.status.toUpperCase()}</span>
              </button>
            ))}
          </div>

          <div className="panel analyze-panel">
            <div className="panel-title"><span className="step-chip">02</span><span>DETECTION SETTINGS</span></div>
            <label>Audio surge sensitivity <span className="lime">{sensitivity.toFixed(2)}</span></label>
            <input type="range" min="0.05" max="0.85" step="0.05" value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))} />
            <div className="range-ends"><span>MORE CANDIDATES</span><span>FEWER CANDIDATES</span></div>
            <div className="form-field">
              <label>FOOTAGE TYPE</label>
              <select value={footageType} onChange={(e) => { setFootageType(e.target.value); localStorage.setItem('replayd_footage_type', e.target.value) }}>
                <option value="compilation">Edited highlights / compilation</option>
                <option value="full_match">Long match / continuous footage</option>
              </select>
            </div>
            <div className="form-field">
              <label>MAXIMUM SUGGESTIONS</label>
              <select value={maxSuggestions} onChange={(e) => setMaxSuggestions(Number(e.target.value))}>
                {[5, 10, 20, 30].map((n) => <option key={n} value={n}>{n} moments</option>)}
              </select>
            </div>
            <button className="btn btn-primary btn-full" disabled={!selected || selected.status !== 'ready'}
              onClick={() => openVideo(selected.id)}>◉ &nbsp; Analyze moments</button>
            <p className="hint">Detection runs on upload: audio surges + scene changes, ranked with evidence. Sensitivity and the suggestion cap filter the queue instantly. Review before export.</p>
          </div>

          <div className="panel panel-library">
            <div className="panel-title"><span className="step-chip">↗</span><span>LAST EXPORT</span></div>
            {lastClip ? (
              <div className="library-row">
                <div><strong>{lastClip.layout}</strong>
                  <small>{new Date(lastClip.created * 1000).toLocaleString()} · {(lastClip.size_bytes / 1048576).toFixed(1)}MB</small></div>
                <button onClick={() => downloadClip(lastClip)}>Download ↓</button>
              </div>
            ) : <div className="empty-mini">Your rendered clip will appear here.</div>}
          </div>
        </aside>

        <div className="studio-main">
          <div className="panel video-panel">
            <div className="panel-top">
              <div><span className="panel-label">VIDEO / SOURCE PREVIEW</span>
                <h3>{selected ? selected.filename.toUpperCase() : 'NO SOURCE SELECTED'}</h3></div>
              <span className="status-tag">{selected ? selected.status.toUpperCase() : 'WAITING FOR VIDEO'}</span>
            </div>
            <div className="video-frame">
              {previewUrl
                ? <video ref={playerRef} src={previewUrl} controls playsInline preload="metadata" />
                : (
                  <div className="video-placeholder">
                    <div className="placeholder-grid" />
                    <div className="placeholder-icon">▶</div>
                    <span>{selected?.status === 'processing' ? 'ANALYZING YOUR FOOTAGE' : 'YOUR MATCH GOES HERE'}</span>
                    <small>{selected?.status === 'processing' ? 'FINDING THE PEAKS…' : 'UPLOAD A VIDEO TO START'}</small>
                  </div>
                )}
            </div>
            <div className="video-bottom">
              <div>{selected?.duration ? `SOURCE ${fmt(selected.duration)} · READY FOR YOUR NEXT EDIT` : 'READY FOR YOUR NEXT EDIT'}</div>
              <div><span className="status-dot" /> CLOUD ENGINE</div>
            </div>
          </div>

          <div className="panel waveform-panel">
            <div className="panel-top">
              <div><span className="panel-label">SIGNAL / TIMELINE</span><h3>EXPLORE THE PEAKS</h3></div>
              <span className="status-tag green">{shown.length} CANDIDATES</span>
            </div>
            {cands.length ? (
              <div className="signal-chart">
                <div className="signal-bars">
                  {bins.map((h, i) => <i key={i} style={{ height: `${Math.max(4, h * 100)}%` }} />)}
                  {selected?.duration && shown.map((c) => (
                    <button key={c.id} className="signal-marker" title={`${fmt(c.timestamp)} · score ${c.fused_score.toFixed(2)}`}
                      style={{ left: `${(c.timestamp / selected.duration) * 100}%` }}
                      onClick={() => pickCandidate(c)} />
                  ))}
                </div>
              </div>
            ) : <div className="signal-chart empty-chart"><span>RUN ANALYSIS TO SEE THE SIGNAL</span></div>}
            <div className="timeline-legend">
              <span><i className="legend-dot lime-bg" /> AUDIO SIGNAL</span>
              <span><i className="legend-dot pink-bg" /> SUGGESTED MOMENT (AUDIO OR VISUAL)</span>
              <span>CLICK A MARKER TO SEEK</span>
            </div>
          </div>

          <div className="panel moment-panel">
            <div className="panel-top">
              <div><span className="panel-label">MOMENT QUEUE</span><h3>SUGGESTED HIGHLIGHTS</h3></div>
              <span className="tiny-sub">REVIEW BEFORE EXPORT</span>
            </div>
            <div className="moments-list">
              {!shown.length && (
                <div className="empty-moments"><span>◎</span><p>No moments yet.</p>
                  <small>{cands.length ? 'Lower the sensitivity to see more candidates.' : 'Analyze footage to surface clip candidates. You can also trim manually.'}</small></div>
              )}
              {shown.map((c, i) => (
                <button key={c.id} className={`moment-row${activeCand?.id === c.id ? ' active' : ''}`} onClick={() => pickCandidate(c)}>
                  <span className="moment-index">{String(i + 1).padStart(2, '0')}</span>
                  <span className="moment-info">
                    <strong>{fmt(c.start)} – {fmt(c.end)}</strong>
                    <small>{c.evidence} · audio {c.audio_score.toFixed(2)} · visual {c.visual_score.toFixed(2)}</small>
                  </span>
                  <span className="moment-score">{c.fused_score.toFixed(2)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <aside className="side-stack edit-stack">
          <div className="panel edit-panel">
            <div className="panel-title"><span className="step-chip pink-chip">03</span><span>CLIP EDITOR</span></div>
            <div className="edit-active">
              <small>SELECTED MOMENT</small>
              <strong>{activeCand ? `${fmt(activeCand.start)} – ${fmt(activeCand.end)}` : 'MANUAL CLIP'}</strong>
            </div>
            <div className="form-field"><label>START / MM:SS</label>
              <input type="text" inputMode="decimal" placeholder="03:45.25" value={startText} onChange={(e) => setStartText(e.target.value)} autoComplete="off" /></div>
            <div className="form-field"><label>END / MM:SS</label>
              <input type="text" inputMode="decimal" placeholder="04:15.25" value={endText} onChange={(e) => setEndText(e.target.value)} autoComplete="off" /></div>
            <p className="hint" style={{ marginTop: -8 }}>Use MM:SS or MM:SS.xx (example: 01:30). Clip boundaries remain editable.</p>
            <div className="form-field"><label>OUTPUT FORMAT</label>
              <select value={layout} onChange={(e) => setLayout(e.target.value)}>
                {LAYOUTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select></div>
            <div className="frame-note"><span>ⓘ</span><span>Center cropping may cut the ball or player out. Full-frame padding is the safer football default.</span></div>
            <button className="btn btn-primary btn-full" disabled={!selected || selected.status !== 'ready' || rendering} onClick={render}>
              ✂ &nbsp; {rendering ? 'Rendering…' : 'Render clip ↗'}
            </button>
            <div className="small-feedback">{selected ? 'Renders on the cloud engine and downloads as MP4.' : 'Select a ready source to render.'}</div>
          </div>
          <div className="panel identity-panel">
            <div className="id-glyph">R<span>.</span></div>
            <div><strong>EDIT WITH INTENT.</strong><p>REPLAYD is an assistant, not an automated referee.</p></div>
          </div>
        </aside>
      </div>
    </section>
  )
}

function Bars({ rows }) {
  if (!rows.length) return <div className="chart-empty"><span>◎</span><strong>NO DATA YET</strong><p>Record campaign posts to unlock this comparison.</p></div>
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="analytics-bars">
      {rows.map((r, i) => (
        <div className="v3-chart-row" key={r.label}>
          <div className="v3-chart-meta"><span>{r.label}</span><small>{r.note}</small><strong>{r.value.toLocaleString()}</strong></div>
          <div className="v3-bar-track"><div className={`v3-bar-fill bar-${i % 4}`} style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  )
}

function Analytics({ data, go }) {
  const items = data.campaigns.campaigns
  const totalViews = items.reduce((a, c) => a + c.views, 0)
  const best = items.reduce((a, c) => (!a || c.views > a.views ? c : a), null)
  const avg = items.length ? Math.round(totalViews / items.length) : 0
  const group = (key) => {
    const m = new Map()
    for (const c of items) {
      const k = c[key] || 'Other'
      const cur = m.get(k) || { label: k, value: 0, posts: 0 }
      cur.value += c.views; cur.posts += 1; m.set(k, cur)
    }
    return [...m.values()].sort((a, b) => b.value - a.value)
      .map((r) => ({ ...r, note: `${r.posts} post${r.posts > 1 ? 's' : ''}` }))
  }
  const cards = [
    ['POSTS RECORDED', items.length.toLocaleString(), 'in your private ledger', 'lime'],
    ['TOTAL VIEWS', totalViews.toLocaleString(), 'observed metrics only', 'pink'],
    ['AVERAGE / POST', items.length ? avg.toLocaleString() : '—', items.length ? 'views per recorded post' : 'no data yet', 'yellow'],
    ['BEST POST', best ? best.views.toLocaleString() : '—', best ? best.title : 'no data yet', 'lime'],
    ['PLATFORMS', new Set(items.map((c) => c.platform)).size.toLocaleString(), 'channels tracked', 'pink'],
    ['BRANDS', new Set(items.map((c) => c.brand).filter(Boolean)).size.toLocaleString(), 'campaign partners', 'yellow'],
  ]
  return (
    <section className="app-view" aria-label="Creator analytics">
      <div className="page-width analytics-v3">
        <div className="app-head analytics-head">
          <div>
            <div className="eyebrow compact">/ WORKSPACE <span className="accent-divider">›</span> FOOTBALL CREATOR STATS</div>
            <h1>SEE WHICH <span className="lime">REELS CONNECT.</span></h1>
            <p>Compare your published posts and improve your next Reel, from metrics you record yourself. No API key needed.</p>
          </div>
          <div className="analytics-header-actions">
            <button className="btn btn-primary btn-sm" onClick={() => go('campaigns')}>↗ Record a post</button>
          </div>
        </div>
        <div className="analytics-banner"><span className="pulse-spot" /> PRIVATE BY DEFAULT <span className="dot-gap">·</span> YOUR RECORDED METRICS <span className="dot-gap">·</span> NO FABRICATED METRICS
          <span className="analytics-source-badge">CLOUD ANALYTICS</span></div>

        <div className="panel analytics-summary-head">
          <span className="panel-label">01 / YOUR REEL STATS</span>
          <div><h3>YOUR REELS AT A GLANCE</h3><span className="stat-pill">{items.length} POSTS</span></div>
          <p>Only observed metrics from your campaign ledger. Cards show “—” when no data exists.</p>
        </div>
        <div className="analytics-v3-metrics" style={{ marginTop: 12 }}>
          {cards.map(([label, value, note, tone]) => (
            <div key={label} className={`analytics-mini-card ${tone}`}>
              <small>{label}</small><strong>{value}</strong><span>{note}</span>
            </div>
          ))}
        </div>

        {!items.length ? (
          <div className="panel analytics-empty-new">
            <div className="empty-visual">↗</div>
            <div><span className="panel-label">YOUR NEXT ADVANTAGE</span><h3>LET THE NUMBERS SPEAK.</h3>
              <p>Record a published post in Campaigns to unlock platform and brand comparisons here.</p></div>
          </div>
        ) : (
          <>
            <div className="analytics-section-title">
              <div><span className="panel-label">02 / DEEP DIVE</span><h2>WHAT DO FANS <span className="lime">WATCH?</span></h2></div>
            </div>
            <div className="analytics-chart-grid">
              <div className="panel analytics-chart-panel">
                <div className="chart-head"><div><span className="chart-kicker">YOUR CHANNELS</span><h3>VIEWS BY PLATFORM</h3></div></div>
                <Bars rows={group('platform')} />
                <p className="chart-foot">Compare platforms cautiously: metrics and audiences differ.</p>
              </div>
              <div className="panel analytics-chart-panel">
                <div className="chart-head"><div><span className="chart-kicker">CAMPAIGN PARTNERS</span><h3>VIEWS BY BRAND</h3></div></div>
                <Bars rows={group('brand')} />
                <p className="chart-foot">Totals from your own records. Public views are not automatically billable.</p>
              </div>
              <div className="panel analytics-chart-panel">
                <div className="chart-head"><div><span className="chart-kicker">YOUR BEST POSTS</span><h3>TOP REELS BY VIEWS</h3></div></div>
                <Bars rows={[...items].sort((a, b) => b.views - a.views).slice(0, 5)
                  .map((c) => ({ label: c.title, value: c.views, note: c.platform }))} />
                <p className="chart-foot">Small samples are less reliable — look for patterns across posts.</p>
              </div>
              <div className="panel analytics-recommendations">
                <div className="panel-top"><h3>WHAT TO TRY NEXT</h3><span className="status-tag">DESCRIPTIVE ONLY</span></div>
                <div className="analytics-tip"><span className="tip-icon">↗</span><div>
                  <strong>Repeat your best format</strong>
                  <p>{best ? `“${best.title}” leads with ${best.views.toLocaleString()} views on ${best.platform}. Make the next clip in that style and compare.` : 'Record posts to get a next-step read.'}</p>
                </div></div>
                <div className="analytics-tip"><span className="tip-icon">◎</span><div>
                  <strong>Keep the ledger current</strong>
                  <p>Update view counts in Campaigns after posting. Analytics only ever shows what you recorded.</p>
                </div></div>
              </div>
            </div>
            <div className="panel analytics-table-panel analytics-v3-table">
              <div className="panel-top">
                <div><span className="panel-label">03 / RECORDS</span><h3>YOUR REEL RECORDS</h3></div>
                <span className="tiny-sub">CURRENT DATASET</span>
              </div>
              <div className="table-scroller">
                <table className="analytics-records">
                  <thead><tr><th>POST</th><th>BRAND</th><th>PLATFORM</th><th>VIEWS</th><th>STATUS</th><th>RECORDED</th></tr></thead>
                  <tbody>
                    {items.map((c) => (
                      <tr key={c.id}><td>{c.title}</td><td>{c.brand || '—'}</td><td>{c.platform}</td>
                        <td>{c.views.toLocaleString()}</td><td>{c.status}</td>
                        <td>{new Date(c.created * 1000).toLocaleDateString()}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function Campaigns({ data, refresh }) {
  const items = data.campaigns.campaigns
  const [form, setForm] = useState({ title: '', brand: '', platform: 'Instagram', views: 0, post_url: '', status: 'posted' })
  const [editing, setEditing] = useState(null)
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('')
  const totalViews = items.reduce((a, c) => a + c.views, 0)
  const best = items.reduce((a, c) => (!a || c.views > a.views ? c : a), null)

  const submit = async (e) => {
    e.preventDefault(); setErr('')
    try {
      const body = { ...form, views: Number(form.views) || 0 }
      if (editing) await api(`/api/campaigns/${editing}`, { method: 'PATCH', body: JSON.stringify(body) })
      else await api('/api/campaigns', { method: 'POST', body: JSON.stringify(body) })
      setForm({ title: '', brand: '', platform: 'Instagram', views: 0, post_url: '', status: 'posted' })
      setEditing(null); setMsg(editing ? 'Campaign updated.' : 'Campaign recorded.')
      await refresh()
    } catch (ex) { setErr(ex.message) }
  }
  const edit = (c) => {
    setEditing(c.id)
    setForm({ title: c.title, brand: c.brand, platform: c.platform, views: c.views, post_url: c.post_url || '', status: c.status })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const remove = async (c) => {
    try { await api(`/api/campaigns/${c.id}`, { method: 'DELETE' }); setMsg('Campaign deleted.'); await refresh() }
    catch (ex) { setErr(ex.message) }
  }

  return (
    <section className="app-view" aria-label="Campaign management">
      <div className="page-width">
        <div className="app-head campaign-page-head">
          <div>
            <div className="eyebrow compact">/ WORKSPACE <span className="accent-divider">›</span> CAMPAIGNS</div>
            <h1>TRACK THE <span className="lime">PAYDAY.</span></h1>
            <p>Manage paid clipping work: logos, music and approved views. Creator-owned records only.</p>
          </div>
        </div>
        {msg && <div className="app-msg">{msg}</div>}
        {err && <div className="app-msg error">{err}</div>}

        <section className="panel clipping-guide" aria-label="Understanding clipping and finding campaign opportunities">
          <div className="clipping-guide-top">
            <div className="clipping-guide-copy">
              <div className="guide-label">/ THE CREATOR ECONOMY</div>
              <h3>CREATE CLIPS. <span>GET PAID FOR REACH.</span></h3>
              <p>Clipping means turning <strong>authorized</strong> creator or brand footage into short-form posts. Some campaigns pay by approved views; others pay a fixed fee or from a reward pool. Each brief sets its own rules.</p>
              <div className="clipping-steps"><span><b>01</b> Find a brief</span><span><b>02</b> Create &amp; post</span><span><b>03</b> Submit &amp; track</span></div>
            </div>
            <div className="discord-spotlight">
              <div className="discord-spotlight-head">
                <div><div className="guide-label discord-label">DISCORD COMMUNITIES</div><h4>WHERE BRIEFS GET SHARED.</h4></div>
              </div>
              <p>Campaign teams often announce new briefs, eligibility rules and submission steps in Discord servers. Read <strong>#rules</strong> and <strong>#announcements</strong>, then follow the campaign's official submission link. Being in a server doesn't guarantee work or payment.</p>
              <div className="discord-links">
                <a href="https://discord.com/servers/content-rewards-1464347192545251422" target="_blank" rel="noopener noreferrer">Content Rewards community ↗</a>
                <a href="https://discord.com/servers/reach-clipping-1196869566484205748" target="_blank" rel="noopener noreferrer">Reach Clipping community ↗</a>
              </div>
            </div>
          </div>
          <div className="opportunity-directory">
            <div className="opportunity-directory-header">
              <div><span className="guide-label">/ EXPLORE OPPORTUNITIES</span><p>Established platforms to research — listings and payouts change.</p></div>
              <span className="opportunity-independent">External destinations</span>
            </div>
            <div className="opportunity-grid">
              {[
                ['https://whop.com/', 'W', 'brand-whop', 'Whop', 'Communities & payouts'],
                ['https://contentrewards.com/c/discover', 'CR', 'brand-content', 'Content Rewards', 'Campaign marketplace'],
                ['https://www.clipster.com/', 'C', 'brand-clipster', 'Clipster', 'Clipping & music briefs'],
                ['https://clipper.spadeclipping.com/', '♠', 'brand-spade', 'Spade', 'Campaigns & community'],
              ].map(([href, mark, cls, name, sub]) => (
                <a key={name} href={href} target="_blank" rel="noopener noreferrer" className="opportunity-brand">
                  <span className={`opportunity-mark ${cls}`} aria-hidden="true">{mark}</span>
                  <span><strong>{name}</strong><small>{sub}</small></span><i aria-hidden="true">↗</i>
                </a>
              ))}
            </div>
            <small className="guide-disclaimer">External sites, not REPLAYD partners. Verify eligibility, rights to footage/music, rates, regional rules and payout terms before participating.</small>
          </div>
        </section>

        <div className="campaign-overview" aria-label="Campaign portfolio summary">
          <div className="campaign-stat focus"><small>POSTS RECORDED</small><strong>{items.length}</strong></div>
          <div className="campaign-stat"><small>TOTAL VIEWS</small><strong>{totalViews.toLocaleString()}</strong></div>
          <div className="campaign-stat"><small>AVERAGE / POST</small><strong>{items.length ? Math.round(totalViews / items.length).toLocaleString() : '—'}</strong></div>
          <div className="campaign-stat"><small>BEST POST</small><strong>{best ? best.views.toLocaleString() : '—'}</strong></div>
        </div>

        <div className="campaign-workspace">
          <aside className="panel campaign-sidebar">
            <div className="panel-title"><span className="step-chip">01</span> CAMPAIGN ROSTER</div>
            <div className="campaign-list">
              {!items.length && <p className="hint">Your saved campaigns will appear here.</p>}
              {items.map((c) => (
                <div key={c.id} className={`campaign-roster-item${editing === c.id ? ' selected' : ''}`}>
                  <div className="campaign-roster-head"><strong>{c.title}</strong>
                    <span className={`status-label status-${c.status}`}>{c.status.toUpperCase()}</span></div>
                  <small>{c.brand || 'No brand'} · {c.platform}</small>
                  <div className="campaign-roster-footer"><span>{new Date(c.created * 1000).toLocaleDateString()}</span><b>{c.views.toLocaleString()} views</b></div>
                  <div className="lib-actions" style={{ marginTop: 12 }}>
                    <button className="campaign-small-button" onClick={() => edit(c)}>Edit</button>
                    <button className="campaign-small-button danger-outline" onClick={() => remove(c)}>Delete</button>
                    {c.post_url && <a className="campaign-small-button" href={c.post_url} target="_blank" rel="noopener noreferrer">Post ↗</a>}
                  </div>
                </div>
              ))}
            </div>
            <div className="hint campaign-note">Records stay in your private workspace. No scraping or paid integrations.</div>
          </aside>

          <div className="campaign-content">
            <div className="panel campaign-form-panel">
              <div className="panel-top">
                <div><div className="panel-label">CAMPAIGN SETTINGS</div>
                  <h3>{editing ? 'EDIT CAMPAIGN' : 'NEW PAID CAMPAIGN'}</h3></div>
                {editing && <button className="campaign-text-btn" onClick={() => setEditing(null)}>Cancel ×</button>}
              </div>
              <form className="campaign-form-grid" onSubmit={submit}>
                <label>Clip / campaign name <input required maxLength="120" placeholder="e.g. Comeback goal edit"
                  value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
                <label>Brand / client <input maxLength="120" placeholder="e.g. Demo Sports"
                  value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></label>
                <label>Platform
                  <select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                    {['Instagram', 'YouTube', 'TikTok', 'X', 'Other'].map((p) => <option key={p}>{p}</option>)}
                  </select></label>
                <label>Status
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="draft">Draft</option><option value="submitted">Submitted</option>
                    <option value="posted">Posted</option><option value="approved">Approved / billable</option>
                    <option value="rejected">Rejected</option>
                  </select></label>
                <label>Views <input type="number" min="0" step="1" value={form.views}
                  onChange={(e) => setForm({ ...form, views: e.target.value })} /></label>
                <label>Published post URL (optional) <input maxLength="1000" placeholder="https://…"
                  value={form.post_url} onChange={(e) => setForm({ ...form, post_url: e.target.value })} /></label>
                <div className="campaign-actions">
                  <button type="submit" className="btn btn-primary">{editing ? 'Save changes ↗' : 'Save campaign ↗'}</button>
                </div>
              </form>
              <p className="hint">Enter cumulative views, not daily increments — updating replaces the count, preventing double-counting. Earnings are calculated from your records; REPLAYD does not verify approval or payout.</p>
            </div>
            {!items.length && (
              <div className="panel campaign-placeholder">
                <div className="display-symbol">$</div>
                <h3>EVERY CAMPAIGN. ONE PLAYBOOK.</h3>
                <p>Record your first paid logo or music post above, then track its views here and in Analytics.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function Library({ data, go }) {
  const [err, setErr] = useState('')
  const download = async (path, name) => {
    try {
      const blob = await apiBlob(path)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = name; a.click()
    } catch (e) { setErr(e.message) }
  }
  return (
    <section className="app-view" aria-label="Project library">
      <div className="page-width">
        <div className="app-head">
          <div>
            <div className="eyebrow compact">/ WORKSPACE <span className="accent-divider">›</span> LIBRARY</div>
            <h1>YOUR <span className="lime">PLAYBOOK.</span></h1>
            <p>Sources and rendered clips in your private workspace. Uploads and clips auto-delete after 24 hours.</p>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => go('studio')}>New clip ↗</button>
        </div>
        {err && <div className="app-msg error">{err}</div>}
        {data.usage && <div className="app-msg">{data.usage.videos}/{data.usage.max_videos} videos · {data.usage.clips} clips · {(data.usage.total_bytes / 1048576).toFixed(1)}MB of {(data.usage.max_total_bytes / 1048576).toFixed(0)}MB used</div>}
        <div className="library-grid">
          <div className="panel">
            <div className="panel-title">SOURCE PROJECTS</div>
            <div className="library-list">
              {!data.videos.length && <div className="loading-placeholder">No sources yet. Upload one in the Studio.</div>}
              {data.videos.map((v) => (
                <div key={v.id} className="library-row">
                  <div><strong>{v.filename}</strong>
                    <small>{v.status}{v.duration ? ` · ${fmt(v.duration)}` : ''} · {new Date(v.created * 1000).toLocaleString()}</small></div>
                  <div className="lib-actions">
                    <button onClick={() => go('studio')}>Open studio</button>
                    {v.status === 'ready' && <button onClick={() => download(`/api/videos/${v.id}/download`, v.filename)}>Download ↓</button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="panel">
            <div className="panel-title">RENDERED CLIPS</div>
            <div className="library-list">
              {!data.clips.length && <div className="loading-placeholder">No rendered clips yet. Render one from a moment in the Studio.</div>}
              {data.clips.map((c) => (
                <div key={c.id} className="library-row">
                  <div><strong>{c.layout}</strong>
                    <small>{new Date(c.created * 1000).toLocaleString()} · {(c.size_bytes / 1048576).toFixed(1)}MB</small></div>
                  <button onClick={() => download(`/api/clips/${c.id}/download`, 'replayd-clip.mp4')}>Download ↓</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function App() {
  const [view, setView] = useState('landing')
  const [authed, setAuthed] = useState(false)
  const [data, setData] = useState({ videos: [], clips: [], campaigns: { campaigns: [], stats: {} }, usage: null })

  const refresh = useCallback(async () => {
    try {
      const [videos, clips, campaigns, usage] = await Promise.all([
        api('/api/videos'), api('/api/clips'), api('/api/campaigns'),
        api('/api/usage').catch(() => null),
      ])
      setData({ videos, clips, campaigns, usage })
    } catch { /* session expired; auth gate handles it */ }
  }, [])

  useEffect(() => {
    getAccessToken().then((t) => { if (t) { setAuthed(true); refresh() } })
  }, [refresh])

  const go = (v) => {
    if (v !== 'landing' && v !== 'auth' && !authed) { setView('auth'); return }
    setView(v)
    window.scrollTo({ top: 0 })
    if (authed) refresh()
  }
  const onAuthed = () => { setAuthed(true); refresh(); setView('studio') }
  const onLogout = async () => {
    await signOut(); setAuthed(false)
    setData({ videos: [], clips: [], campaigns: { campaigns: [], stats: {} }, usage: null })
    setView('landing')
  }

  return (
    <>
      <div className="page-noise" aria-hidden="true" />
      <Header view={view} go={go} authed={authed} onLogout={onLogout} />
      <main>
        {view === 'landing' && <Landing go={go} />}
        {view === 'auth' && <Auth done={onAuthed} />}
        {view === 'studio' && <Studio data={data} refresh={refresh} go={go} />}
        {view === 'analytics' && <Analytics data={data} go={go} />}
        {view === 'campaigns' && <Campaigns data={data} refresh={refresh} />}
        {view === 'library' && <Library data={data} go={go} />}
      </main>
      <Footer />
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
