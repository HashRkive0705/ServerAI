import { useState } from 'react'
import { useAuth } from '../context/AuthContext'

export default function LoginScreen() {
const { signIn } = useAuth()

const [email, setEmail] = useState('manager@restaurant.com')
const [password, setPassword] = useState('Zaykedar@123')
const [loading, setLoading] = useState(false)
const [error, setError] = useState('')

async function handleLogin(e: React.FormEvent) {
e.preventDefault()


console.log('BUTTON CLICKED')

setLoading(true)
setError('')

try {
  await signIn(email, password)

  console.log('LOGIN SUCCESS')
} catch (err: any) {
  console.error(err)
  setError(err.message || 'Failed to sign in')
} finally {
  setLoading(false)
}


}

return (
<div
style={{
minHeight: '100vh',
background: '#111111',
display: 'flex',
alignItems: 'center',
justifyContent: 'center',
padding: '24px',
fontFamily: 'Arial, sans-serif',
}}
>
<div
style={{
width: '100%',
maxWidth: '420px',
background: '#1E1E1E',
border: '1px solid #2B2B2B',
borderRadius: '24px',
padding: '32px',
}}
>
<div style={{ textAlign: 'center', marginBottom: '32px' }}>
<div
style={{
width: '56px',
height: '56px',
borderRadius: '16px',
background: '#D4AF37',
color: '#111111',
display: 'flex',
alignItems: 'center',
justifyContent: 'center',
fontWeight: 'bold',
fontSize: '24px',
margin: '0 auto 16px',
}}
>
S </div>


      <h1 style={{ margin: 0, fontSize: '32px', color: '#F5F5F5' }}>
        ServeAI
      </h1>

      <p style={{ color: '#AAAAAA', marginTop: '8px' }}>
        Restaurant OS
      </p>
    </div>

    <form onSubmit={handleLogin}>
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email address"
        style={{
          width: '100%',
          padding: '14px',
          borderRadius: '12px',
          border: '1px solid #333',
          background: '#111',
          color: 'white',
          marginBottom: '16px',
          boxSizing: 'border-box',
        }}
      />

      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password"
        style={{
          width: '100%',
          padding: '14px',
          borderRadius: '12px',
          border: '1px solid #333',
          background: '#111',
          color: 'white',
          marginBottom: '16px',
          boxSizing: 'border-box',
        }}
      />

      {error && (
        <div
          style={{
            color: '#fca5a5',
            marginBottom: '12px',
            fontSize: '14px',
          }}
        >
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        style={{
          width: '100%',
          padding: '14px',
          borderRadius: '12px',
          border: 'none',
          background: '#D4AF37',
          color: '#111111',
          fontWeight: 'bold',
          cursor: 'pointer',
        }}
      >
        {loading ? 'Signing In...' : 'Sign In →'}
      </button>
    </form>
  </div>
</div>


)
}
