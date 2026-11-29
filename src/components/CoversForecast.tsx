import { useState } from 'react'
import { supabase } from '../lib/supabase'

type Forecast = { date: string; value: number; model: 'random_forest' | 'seasonal_naive'; mae: number }

export default function CoversForecast({ restaurantId }: { restaurantId: string }) {
  const [forecast, setForecast] = useState<Forecast | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')

  async function load(exportCsv: boolean) {
    setPending(true)
    setMessage('')
    if (!exportCsv) setForecast(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        setMessage('Sign in to access reservation covers.')
        return
      }
      const endpoint = exportCsv ? '/api/daily-covers' : '/api/forecast'
      const response = await fetch(endpoint + '?' + new URLSearchParams({ restaurantId }), {
        headers: { Authorization: 'Bearer ' + session.access_token },
        signal: AbortSignal.timeout(22000)
      })
      if (!response.ok) {
        setMessage(response.status === 422
          ? 'A forecast requires 84 consecutive days of recorded completed reservation covers.'
          : response.status === 403 ? 'Restaurant manager access is required.' : 'Unable to load reservation covers. Try again.')
        return
      }
      if (exportCsv) {
        const url = URL.createObjectURL(await response.blob())
        const link = document.createElement('a')
        link.href = url
        link.download = 'daily-reservation-covers.csv'
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      } else {
        setForecast(await response.json() as Forecast)
      }
    } catch {
      setMessage('Reservation covers are temporarily unavailable.')
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      {forecast && (
        <div className="mt-3" aria-live="polite">
          <p className="text-lg font-semibold text-white">{Math.round(forecast.value)} reservation covers</p>
          <p className="text-xs text-gray-400">For {forecast.date} · {forecast.model === 'random_forest' ? 'Random Forest' : 'Weekly baseline'} · Holdout MAE {forecast.mae.toFixed(1)} covers</p>
        </div>
      )}
      {message && <p role="status" className="mt-2 text-xs text-gray-400">{message}</p>}
      <div className="mt-4 flex flex-wrap gap-3 text-xs text-[#E6B94F]">
        <button type="button" disabled={pending} onClick={() => void load(false)}>{pending ? 'Loading…' : 'Get forecast'}</button>
        <button type="button" disabled={pending} onClick={() => void load(true)}>Download covers CSV</button>
      </div>
    </>
  )
}
