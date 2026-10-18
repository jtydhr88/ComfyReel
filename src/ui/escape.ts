import { useEffect, useRef } from 'react'

const layers: { current: () => void }[] = []

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || document.querySelector('.cr-popover')) return
  layers[layers.length - 1]?.current()
}

export function useEscape(close: () => void) {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!layers.length) document.addEventListener('keydown', onKey)
    layers.push(ref)
    return () => {
      layers.splice(layers.indexOf(ref), 1)
      if (!layers.length) document.removeEventListener('keydown', onKey)
    }
  }, [])
}
