import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { App } from './App'

const Spike3D = lazy(() => import('./spike3d/Spike'))

const SPIKE_PARAMS = [
  'prueba3d',
  'sim',
  'vista',
  'medir',
  'sin',
  'etiquetas',
  'lluvia',
  'ficha',
  'calidad',
  'embebido',
  'plano',
] as const

const asks3d = () => new URLSearchParams(window.location.search).get('prueba3d') === '1'
/** The program opens in the lab. An address that names a page of the office opens that page. */
const readLab = () => typeof window !== 'undefined' && (asks3d() || !/^#[a-z]/i.test(window.location.hash) || window.location.hash.startsWith('#sesion-laboratorio'))

export const Root: React.FC = () => {
  const [show3D, setShow3D] = useState<boolean>(readLab)
  const [inApp3D, setInApp3D] = useState<boolean>(() => typeof window !== 'undefined' && !asks3d())

  useEffect(() => {
    const onPopState = () => {
      const next = readLab()
      setShow3D(next)
      if (!next) setInApp3D(false)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const switchTo3D = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.set('prueba3d', '1')
      window.history.replaceState(window.history.state, '', url.toString())
    }
    setInApp3D(true)
    setShow3D(true)
  }, [])

  const switchTo2D = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      for (const k of SPIKE_PARAMS) url.searchParams.delete(k)
      if (!url.hash) url.hash = '#office'
      window.history.replaceState(window.history.state, '', url.toString())
    }
    setInApp3D(false)
    setShow3D(false)
  }, [])

  return show3D ? (
    <Suspense fallback={<p className="spike-loading">Loading the 3D lab…</p>}>
      <Spike3D onSwitchTo2D={switchTo2D} embedded={inApp3D} />
    </Suspense>
  ) : (
    <App onSwitchTo3D={switchTo3D} />
  )
}
