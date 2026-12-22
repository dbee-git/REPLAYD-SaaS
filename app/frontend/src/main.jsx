import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { supabase, supabaseEnabled, getAccessToken, signOut } from './supabase.js'

const API = import.meta.env.VITE_API_URL || ''
async function api(path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getAccessToken()}`, ...(opts.headers || {}) },
  })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
  return r.json()
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

function Landing({ go }) {
  return (
    <main className="wrap">
      <nav><b>REPLAYD</b><button onClick={go}>Log in</button></nav>
      <h1>Match video in. Vertical highlight clips out.</h1>
      <p>Upload football footage, get ranked highlight candidates from crowd-noise
         and shot-transition signals, export 9:16 clips for Reels/Shorts, and
         track campaign views. Built by a creator with 80M+ views.</p>
      <button className="primary" onClick={go}>Start free</button>
      <p className="muted">Rules-based candidate ranker — you review every clip. No fake AI claims.</p>
    </main>
  )
}

function Auth({ done }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [mode, setMode] = useState('login'); const [err, setErr] = useState('')
  const submit = async () => {
    try {
      if (supabaseEnabled) {
        const fn = mode === 'login' ? 'signInWithPassword' : 'signUp'
        const { data, error } = await supabase.auth[fn]({ email, password })
        if (error) throw error
        if (!data.session) { setErr('Check your email to confirm your account, then log in.'); return }
      } else {
        const r = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify({ email, password }) })
        localStorage.setItem('replayd_token', r.token)
      }
      done()
    } catch (e) { setErr(e.message) }
  }
  return (
    <main className="wrap narrow">
      <h1>{mode === 'login' ? 'Log in' : 'Create account'}</h1>
      <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {err && <p className="err">{err}</p>}
      <button className="primary" onClick={submit}>{mode === 'login' ? 'Log in' : 'Sign up'}</button>
      <button onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? 'No account? Sign up' : 'Have an account? Log in'}</button>
    </main>
  )
}

function Dashboard() {
  const [videos, setVideos] = useState([]); const [selected, setSelected] = useState(null)
  const [cands, setCands] = useState([]); const [campaigns, setCampaigns] = useState({ campaigns: [], stats: {} })
  const [msg, setMsg] = useState(''); const [form, setForm] = useState({ title: '', brand: '', views: 0 })
  const [usage, setUsage] = useState(null)

  const load = async () => {
    setVideos(await api('/api/videos'))
    setCampaigns(await api('/api/campaigns'))
    setUsage(await api('/api/usage').catch(() => null))
  }
  useEffect(() => { load().catch((e) => setMsg(e.message)) }, [])
  useEffect(() => {
    const t = setInterval(() => { if (videos.some((v) => v.status === 'processing')) load() }, 3000)
    return () => clearInterval(t)
  }, [videos])

  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return
    const fd = new FormData(); fd.append('file', file)
    setMsg('Uploading…')
    try {
      const r = await fetch(API + '/api/videos', { method: 'POST', body: fd, headers: { Authorization: `Bearer ${await getAccessToken()}` } })
      if (!r.ok) throw new Error((await r.json()).detail)
      setMsg('Processing — candidates appear when ready.'); load()
    } catch (err) { setMsg(err.message) }
  }
  const open = async (vid) => {
    const r = await api(`/api/videos/${vid}/candidates`)
    setSelected(r.video); setCands(r.candidates)
  }
  const exportClip = async (cid) => {
    setMsg('Rendering 9:16 clip…')
    try {
      const r = await api('/api/clips/export', { method: 'POST', body: JSON.stringify({ candidate_id: cid }) })
      const blob = await (await fetch(API + r.download, { headers: { Authorization: `Bearer ${await getAccessToken()}` } })).blob()
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'replayd-clip.mp4'; a.click()
      setMsg('Clip exported.')
    } catch (e) { setMsg(e.message) }
  }
  const addCampaign = async () => {
    await api('/api/campaigns', { method: 'POST', body: JSON.stringify({ ...form, views: Number(form.views) }) })
    setForm({ title: '', brand: '', views: 0 }); load()
  }

  return (
    <main className="wrap">
      <nav><b>REPLAYD Dashboard</b>
        <button onClick={async () => { await signOut(); location.reload() }}>Log out</button></nav>
      {msg && <p className="muted">{msg}</p>}
      <section>
        <h2>Upload match video</h2>
        <p className="muted">mp4/mov/mkv/webm · max 350MB · max 20 min · auto-deleted after 24h</p>
        {usage && <p className="muted">{usage.videos}/{usage.max_videos} videos stored · {(usage.total_bytes / 1048576).toFixed(1)}MB of {(usage.max_total_bytes / 1048576).toFixed(0)}MB used</p>}
        <input type="file" accept="video/*" onChange={upload} />
      </section>
      <section>
        <h2>Your videos</h2>
        {videos.map((v) => (
          <div key={v.id} className="row">
            <span>{v.filename} — {v.status}{v.duration ? ` · ${fmt(v.duration)}` : ''}{v.error ? ` · ${v.error}` : ''}</span>
            {v.status === 'ready' && <button onClick={() => open(v.id)}>Candidates</button>}
          </div>
        ))}
      </section>
      {selected && (
        <section>
          <h2>Highlight candidates — {selected.filename}</h2>
          {cands.map((c) => (
            <div key={c.id} className="row">
              <span>{fmt(c.start)}–{fmt(c.end)} · score {c.fused_score.toFixed(2)} · {c.evidence}</span>
              <button onClick={() => exportClip(c.id)}>Export 9:16</button>
            </div>
          ))}
          {!cands.length && <p className="muted">No candidates above threshold in this video.</p>}
        </section>
      )}
      <section>
        <h2>Campaign tracking</h2>
        <p className="muted">{campaigns.stats.posts || 0} posts · {(campaigns.stats.total_views || 0).toLocaleString()} total views</p>
        {campaigns.campaigns.map((c) => (
          <div key={c.id} className="row"><span>{c.title} · {c.brand} · {c.platform} · {c.views.toLocaleString()} views</span></div>
        ))}
        <div className="row">
          <input placeholder="Clip title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input placeholder="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          <input type="number" placeholder="Views" value={form.views} onChange={(e) => setForm({ ...form, views: e.target.value })} />
          <button onClick={addCampaign}>Add</button>
        </div>
      </section>
    </main>
  )
}

function App() {
  const [view, setView] = useState('landing')
  useEffect(() => { getAccessToken().then((t) => { if (t) setView('dash') }) }, [])
  if (view === 'landing') return <Landing go={() => setView('auth')} />
  if (view === 'auth') return <Auth done={() => setView('dash')} />
  return <Dashboard />
}
createRoot(document.getElementById('root')).render(<App />)
