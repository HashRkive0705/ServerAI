import { createContext, useContext, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

type Profile = {
  id: string
  restaurant_id: string | null
  full_name: string | null
  phone: string | null
  email: string | null
  role: 'admin' | 'manager' | 'staff' | 'kitchen' | 'customer'
  avatar_url: string | null
}

type AuthContextType = {
  user: User | null
  profile: Profile | null
  restaurantId: string | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  reloadProfile: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profileResult, setProfileResult] = useState<{ userId: string; profile: Profile | null } | null>(null)
  const [sessionReady, setSessionReady] = useState(false)
  const [profileRevision, setProfileRevision] = useState(0)
  const userId = user?.id
  const profile = profileResult?.userId === userId ? profileResult?.profile ?? null : null
  const loading = !sessionReady || Boolean(userId && profileResult?.userId !== userId)

  useEffect(() => {
    // INITIAL_SESSION and subsequent login/logout events use the same source.
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      if (!session) setProfileResult(null)
      if (event === 'TOKEN_REFRESHED') setProfileRevision(revision => revision + 1)
      setSessionReady(true)
    })

    return () => {
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    const refresh = () => setProfileRevision(revision => revision + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [userId])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    void (async () => {
      try {
        const { data, error } = await supabase.from('profiles')
          .select('id,restaurant_id,full_name,phone,email,role,avatar_url')
          .eq('id', userId).abortSignal(controller.signal).single()
        if (!controller.signal.aborted) {
          setProfileResult({ userId, profile: error || data?.id !== userId ? null : data as Profile })
        }
      } catch {
        if (!controller.signal.aborted) setProfileResult({ userId, profile: null })
      }
    })()
    return () => controller.abort()
  }, [userId, profileRevision])

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) throw error
  }

  async function signOut() {
    await supabase.auth.signOut()
  }

  const restaurantId = profile?.restaurant_id ?? null

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        restaurantId,
        loading,
        signIn,
        signOut,
        reloadProfile: () => {
          setProfileResult(null)
          setProfileRevision(revision => revision + 1)
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }

  return context
}
