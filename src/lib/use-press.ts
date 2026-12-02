import { useCallback, useRef } from 'react'
import type { MouseEvent, PointerEvent } from 'react'

/**
 * Tap + optional long-press (450ms) on one element. Pointer events give
 * instant response and movement-cancel (scrolling); a click fallback keeps
 * keyboards, screen readers, and other non-pointer activations working.
 *
 * A touch must never also get the browser's own click. The browser hit-tests
 * that click after the finger lifts, and by then the tap has often re-sorted
 * the list, so it lands on whatever slid under the finger: the next row's done
 * button (logging that too), or the backdrop of the sheet a long-press just
 * opened (closing it). Cancelling touchend stops the browser making that click
 * at all. A mouse's click comes straight after pointerup, on the same element,
 * and is dropped.
 */
export function usePress(onTap: () => void, onLongPress?: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const longFired = useRef(false)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const suppressClick = useRef(false)

  // Native, on the element itself: React only hears events that bubble up to
  // its root, which this one can't once the tap has re-rendered its row away.
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return
    const onTouchEnd = (e: TouchEvent) => {
      if (!e.cancelable) return // a scroll took the touch over; no click follows
      e.preventDefault()
      suppressClick.current = false // no click is coming to drop
    }
    el.addEventListener('touchend', onTouchEnd, { passive: false })
    return () => el.removeEventListener('touchend', onTouchEnd)
  }, [])

  function clear() {
    clearTimeout(timer.current)
    timer.current = undefined
  }

  return {
    ref,
    onPointerDown: (e: PointerEvent) => {
      longFired.current = false
      suppressClick.current = false
      origin.current = { x: e.clientX, y: e.clientY }
      if (onLongPress) {
        timer.current = setTimeout(() => {
          longFired.current = true
          navigator.vibrate?.(10)
          onLongPress()
        }, 450)
      }
    },
    onPointerMove: (e: PointerEvent) => {
      if (!origin.current) return
      if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 12) {
        clear()
        origin.current = null
        suppressClick.current = true
      }
    },
    onPointerUp: () => {
      clear()
      if (origin.current) {
        suppressClick.current = true
        if (!longFired.current) onTap()
      }
      origin.current = null
    },
    onPointerCancel: () => {
      clear()
      origin.current = null
      suppressClick.current = true
    },
    onPointerLeave: () => {
      clear()
      origin.current = null
    },
    onClick: () => {
      if (suppressClick.current) {
        suppressClick.current = false
        return
      }
      onTap()
    },
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  }
}
