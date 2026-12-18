import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { House, LocateFixed, MapPinOff, Minus, Plus, RotateCw } from 'lucide-react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Plan, Point, Scenario } from './api'
import { destination, remaining } from './api'

type Positions = Record<string, { x: number; y: number }>

// Preserve relative positions without showing invented geography when tiles are unavailable.
function schematic(points: Point[], width: number, height: number): Positions {
  const lats = points.map(p => p.lat)
  const lons = points.map(p => p.lon)
  const lng = (Math.min(...lons) + Math.max(...lons)) / 2
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2
  const factor = Math.cos(lat * Math.PI / 180)
  const scale = Math.min((width - (width < 500 ? 82 : 126)) / ((Math.max(...lons) - Math.min(...lons)) * factor || 1),
    (height - 222) / (Math.max(...lats) - Math.min(...lats) || 1))
  return Object.fromEntries(points.map(p => [p.id, {
    x: width / 2 + (p.lon - lng) * factor * scale,
    y: height / 2 - 14 - (p.lat - lat) * scale,
  }]))
}

export default function AllocationMap({ data, selected, select, plan }: {
  data: Scenario; selected: string; select: (id: string) => void; plan?: Plan
}) {
  const points = useMemo(() => [...data.groups, ...data.shelters], [data])
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const reduced = useReducedMotion()
  const [positions, setPositions] = useState<Positions>({})
  const [phase, setPhase] = useState<'loading' | 'ready' | 'offline'>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const container = host.current
    if (!container || !points.length) return
    let disposed = false
    let map: MapLibreMap | undefined
    let ready = false
    let frame = 0
    const update = () => {
      if (disposed) return
      if (map && ready) {
        const current = map
        setPositions(Object.fromEntries(points.map(p => [p.id, current.project([p.lon, p.lat])])))
      } else {
        setPositions(schematic(points, container.clientWidth, container.clientHeight))
      }
    }
    const resize = new ResizeObserver(() => {
      map?.resize()
      update()
    })
    resize.observe(container)
    const timer = window.setTimeout(fail, 15000)

    function fail() {
      if (disposed) return
      disposed = true
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      resize.disconnect()
      mapRef.current = null
      map?.remove()
      setPhase('offline')
    }
    import('./basemap').then(({ createMap }) => {
      if (disposed) return
      map = createMap(container, points)
      mapRef.current = map
      map.on('load', () => {
        if (disposed) return
        clearTimeout(timer)
        ready = true
        update()
        setPhase('ready')
      })
      map.on('move', () => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(update)
      })
      map.on('webglcontextlost', () => queueMicrotask(fail))
      map.on('error', () => queueMicrotask(fail))
    }).catch(fail)
    return () => {
      if (disposed) return
      disposed = true
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      resize.disconnect()
      mapRef.current = null
      map?.remove()
    }
  }, [attempt, points])

  useEffect(() => {
    const container = host.current
    if (!container || phase !== 'offline') return
    const resize = new ResizeObserver(() => {
      setPositions(schematic(points, container.clientWidth, container.clientHeight))
    })
    resize.observe(container)
    return () => resize.disconnect()
  }, [phase, points])

  function retry() {
    setPhase('loading')
    setAttempt(n => n + 1)
  }
  const duration = reduced ? 0 : 260
  return <section className="map" aria-label="Delhi allocation map">
    <div ref={host} className={'absolute inset-0 ' + (phase !== 'ready' ? 'invisible' : '')}/>
    <div className="map-info">
      {phase === 'ready' ? <>Delhi <span> / </span> Allocation map</> : !points.length ? 'No locations' :
        phase === 'loading' ? 'Loading Delhi map…' :
        <><MapPinOff size={15}/>Map unavailable · Schematic
          <button aria-label="Retry map" onClick={retry}><RotateCw size={15}/></button></>}
    </div>
    {phase === 'ready' && <div className="controls">
      <button aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn({ duration })}><Plus/></button>
      <button aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut({ duration })}><Minus/></button>
      <button aria-label="Fit all locations" onClick={() => {
        const lons = points.map(p => p.lon)
        const lats = points.map(p => p.lat)
        mapRef.current?.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
          { duration, padding: (host.current?.clientWidth ?? 0) < 500
              ? { left: 40, right: 42, top: 84, bottom: 128 }
              : { left: 68, right: 75, top: 74, bottom: 128 }, maxZoom: 15 })
      }}><LocateFixed/></button>
    </div>}
    <svg className="links" width="100%" height="100%" aria-hidden="true">
      <AnimatePresence>
        {plan?.assignments.map(([gid, sid]) => {
          if (!sid || !positions[gid] || !positions[sid]) return null
          const a = positions[gid], b = positions[sid]
          const active = [gid, sid].includes(selected)
          const coords = { x1: a.x, x2: b.x, y1: a.y, y2: b.y }
          return <motion.g key={gid + '-' + sid} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.32 }}>
            <line {...coords} stroke="white" strokeWidth={active ? 7 : 5}/>
            <line {...coords} stroke={active ? '#006658' : '#315675'} strokeWidth={active ? 4 : 3}
              strokeDasharray="8 4"/>
          </motion.g>
        })}
      </AnimatePresence>
    </svg>
    {points.map(p => {
      const xy = positions[p.id]
      if (!xy) return null
      const building = 'capacity' in p
      const unassigned = !building && destination(plan, p.id) === null
      const free = building ? remaining(data, plan, p) : 0
      return <button key={p.id} className={'pin ' + (building ? 'building' : unassigned ? 'unplaced' : '')}
        aria-pressed={p.id === selected} onClick={() => select(p.id)}
        aria-label={building ? 'Shelter ' + p.id + ', ' + free + ' beds left' :
          'Group ' + p.id + ', ' + p.size + ' people' + (unassigned ? ', unassigned' : '')}
        style={{ left: xy.x, top: xy.y }}>
        {building ? <><House size={19}/>{p.id}<span>{p.open ? free + ' left' : 'Closed'}</span></> : p.id}
      </button>
    })}
    <div className="legend">
      <span><i/>Group</span><span><House size={15}/>Shelter</span>
      <span><b/>Straight-line links</span>
    </div>
  </section>
}
