import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type AuthContextType = {
user: any
loading: boolean
signIn: (email: string, password: string) => Promise<void>
signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
const [user, setUser] = useState<any>(null)
const [loading, setLoading] = useState(true)

useEffect(() => {
// Restore session on refresh
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        setUser(session?.user ?? null)
      })
      .catch((err) => {
        console.error('Failed to get session:', err)
      })
      .finally(() => {
        setLoading(false)
      })


// Listen for login/logout changes
const { data: listener } = supabase.auth.onAuthStateChange(
  (_event, session) => {
    setUser(session?.user ?? null)
  }
)

return () => {
  listener.subscription.unsubscribe()
}


}, [])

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

return (
<AuthContext.Provider value={{ user, loading, signIn, signOut }}>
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
