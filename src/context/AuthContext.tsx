import { createContext, useContext, useEffect, useState } from 'react'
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
  user: any
  profile: Profile | null
  restaurantId: string | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  async function loadProfile(userId: string) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (error) {
      console.error('Failed to load profile:', error)
      setProfile(null)
      return
    }

    setProfile(data)
  }

  useEffect(() => {
    // Restore session on refresh
    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        const currentUser = session?.user ?? null
        setUser(currentUser)

        if (currentUser) {
          await loadProfile(currentUser.id)
        }
      })
      .catch((err) => {
        console.error('Failed to get session:', err)
      })
      .finally(() => {
        setLoading(false)
      })

    // Listen for login/logout changes
    const {
      data: listener,
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null
      setUser(currentUser)

      if (!currentUser) {
        setProfile(null)
      }
    })

    return () => {
      listener.subscription.unsubscribe()
    }
  }, [])

  // Load profile whenever the authenticated user changes
  useEffect(() => {
    if (!user) {
      setProfile(null)
      return
    }

    loadProfile(user.id)
  }, [user])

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