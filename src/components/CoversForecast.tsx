import { useState } from 'react'
import { supabase } from '../lib/supabase'

type Forecast = {
  date: string
  value: number
  model: 'random_forest' | 'seasonal_naive'
  mae: number
  trained_through: string
  evaluation: { from: string; days: number; rmse: number; weekly_baseline_mae: number }
}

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
        if (!exportCsv && response.status === 422) {
          const { history } = await response.json()
          const count = history?.recorded_days
          const coverage = Number.isSafeInteger(count) && count >= 0 && count < 84
            ? `Found ${count} of 84 required days in the current window. ` : ''
          setMessage(coverage + 'Review completed reservations and closure dates in the covers CSV. The model cannot distinguish missing records from days with no covers.')
        } else {
          setMessage(response.status === 403 ? 'Restaurant manager access is required.' : 'Unable to load reservation covers. Try again.')
        }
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
        const result: Forecast = await response.json()
        if (!result?.evaluation || !Number.isFinite(result.evaluation.weekly_baseline_mae)) {
          throw new Error('Forecast evaluation is unavailable')
        }
        setForecast(result)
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
          <p className="text-xs text-gray-400">For {forecast.date} · {forecast.model === 'random_forest' ? 'Random Forest' : 'Weekly baseline'}</p>
          <dl className="mt-2 space-y-1 text-xs text-gray-300">
            <div><dt className="inline font-medium">Evaluation dates</dt> <dd className="inline">{forecast.evaluation.from} through {forecast.trained_through} ({forecast.evaluation.days} days)</dd></div>
            <div><dt className="inline font-medium">Average absolute error</dt> <dd className="inline">{forecast.mae.toFixed(1)} covers</dd></div>
            <div><dt className="inline font-medium">Weekly baseline error</dt> <dd className="inline">{forecast.evaluation.weekly_baseline_mae.toFixed(1)} covers</dd></div>
          </dl>
          <p className="mt-2 text-xs text-gray-300">The error shown describes past forecast performance. Compare today’s bookings and service changes before adjusting staffing or prep.</p>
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
