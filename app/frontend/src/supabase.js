// Supabase Auth is used only when both Vite env vars are present
// (production). Locally they are absent and the app falls back to the
// backend's local email/password endpoints — zero accounts needed.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabase = url && anonKey ? createClient(url, anonKey) : null
export const supabaseEnabled = Boolean(supabase)

export async function getAccessToken() {
  if (supabase) {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token || ''
  }
  return localStorage.getItem('replayd_token') || ''
}

export async function signOut() {
  if (supabase) await supabase.auth.signOut()
  localStorage.removeItem('replayd_token')
}
