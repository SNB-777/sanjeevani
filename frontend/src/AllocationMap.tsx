import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Ban, Check, LockKeyhole, Layers, List, MapPin, House, LocateFixed, MapPinOff, Minus, Plus, RotateCw } from 'lucide-react'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { Plan, Point, Scenario } from './api'
import { destination, remaining } from './api'

const narrowScreen = window.matchMedia('(max-width: 850px)')
function onResize(update: () => void) {
  narrowScreen.addEventListener('change', update)
  return () => narrowScreen.removeEventListener('change', update)
}

const shortId = (id:string) => id.length>8 ? id.slice(0,2)+'…'+id.slice(-4) : id
type Positions = Record<string, { x: number; y: number }>

// Preserve relative positions without showing invented geography when tiles are unavailable.
function schematic(points: Point[], width: number, height: number): Positions {
  const lats = points.map(p => p.lat)
  const lons = points.map(p => p.lon)
  const lng = (Math.min(...lons) + Math.max(...lons)) / 2
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2
  const factor = Math.cos(lat * Math.PI / 180)
  const scale = Math.min((width - (width < 500 ? 82 : 126)) / ((Math.max(...lons) - Math.min(...lons)) * factor || 1),
    Math.max(30,height - (height < 310 ? 74 : 180)) / (Math.max(...lats) - Math.min(...lats) || 1))
  return Object.fromEntries(points.map(p => [p.id, {
    x: width / 2 + (p.lon - lng) * factor * scale,
    y: height / 2 - 14 - (p.lat - lat) * scale,
  }]))
}

export default function AllocationMap({ data, selected, select, plan, alternative, picking, pick, scenario, expand, cancel, citizen }: {
  citizen?: "hi" | "en"
  picking: boolean; pick: (coords: Pick<Point, 'lon' | 'lat'>) => void
  data: Scenario; selected: string; select: (id: string) => void; plan?: Plan
  alternative?: Plan; scenario: string; expand: () => void; cancel: () => void
}) {
  const hi = citizen === 'hi'
  const narrow = useSyncExternalStore(onResize, () => narrowScreen.matches)
  const dense = data.groups.length + data.shelters.length > 18
  // A phone inspector leaves only a short strip for the map. Fit the selected
  // placement and its alternatives there, then restore the city on dismissal.
  const focus = dense && narrow && !picking ? selected : ''
  const points = useMemo(() => {
    if (citizen) return []
    const all = [...data.groups, ...data.shelters]
    if (!focus) return all
    const visible = new Set([focus])
    for (const path of [plan ?? data.locked, alternative]) {
      for (const [from,to] of path?.assignments ?? []) {
        if (to && (focus === from || focus === to)) {
          visible.add(from)
          visible.add(to)
        }
      }
    }
    return all.filter(p=>visible.has(p.id))
  }, [data,citizen,focus,plan,alternative])
  const needsAccess = data.groups.find(g=>g.id===selected)?.needs_access
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const reduced = useReducedMotion()
  const overlay = useRef<HTMLElement>(null)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'offline'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [style, setStyle] = useState('positron')
  const autoFit = useRef(true)
  const latest = useRef(points)
  const frame = useRef<typeof import('./basemap').frame | null>(null)
  useLayoutEffect(() => { latest.current = points }, [points])

  function fit(duration = 0) {
    const locations = latest.current
    const map = mapRef.current
    if (!map || !frame.current || !locations.length) return
    const lons = locations.map(p => p.lon), lats = locations.map(p => p.lat)
    autoFit.current = true
    map.resize()
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
      { ...frame.current(map.getContainer()), duration })
  }

  useEffect(() => {
    const container = host.current
    if (!container) return
    let disposed = false
    let map: MapLibreMap | undefined
    const timer = window.setTimeout(fail, 15000)
    function fail() {
      if (disposed) return
      disposed = true
      clearTimeout(timer)
      mapRef.current = null
      map?.remove()
      setPhase('offline')
    }
    import('./basemap').then(module => {
      if (disposed) return
      frame.current = module.frame
      map = module.createMap(container, latest.current, 'https://tiles.openfreemap.org/styles/' + style)
      mapRef.current = map
      map.on('movestart', e => { if (e.originalEvent) autoFit.current = false })
      map.on('load', () => {
        if (disposed || !map) return
        clearTimeout(timer)
        module.addConnections(map)
        map.addSource('locations', {type:'geojson', data:{type:'FeatureCollection', features:[]}})
        map.addLayer({
          id:'location-labels', type:'symbol', source:'locations',
          layout:{
            'text-field':['step',['zoom'],['case',['get','priority'],['get','id'],''],11,['get','id'],12.5,['get','label']],
            'text-font':['Noto Sans Bold'], 'text-size':13, 'text-padding':5,
            'text-variable-anchor':['bottom','top','left','right'],
            'text-radial-offset':1.65, 'text-justify':'auto', 'text-max-width':10,
            'symbol-sort-key':['get','order'],
          },
          paint:{
            'text-color':['get','ink'], 'text-halo-color':'#ffffff', 'text-halo-width':2.4,
          },
        })
        setPhase('ready')
      })
      map.on('webglcontextlost', () => queueMicrotask(fail))
      map.on('error', () => queueMicrotask(fail))
    }).catch(fail)
    return () => {
      if (disposed) return
      disposed = true
      clearTimeout(timer)
      mapRef.current = null
      map?.remove()
    }
  }, [attempt, style])

  useLayoutEffect(() => {
    if (phase === 'ready') fit()
  }, [scenario, phase, focus, alternative])

  useEffect(() => {
    if (phase !== 'ready') return
    const source = mapRef.current?.getSource<GeoJSONSource>('locations')
    if (!source) return
    source.setData({ type: 'FeatureCollection', features: points.map(p => {
      const building = 'capacity' in p
      const active = p.id === selected
      const unplaced = !building && destination(plan, p.id) === null
      const beds = building ? remaining(data, plan, p) : 0
      return {type:'Feature', geometry:{type:'Point', coordinates:[p.lon,p.lat]}, properties:{
        id:shortId(p.id), label:building ? shortId(p.id) + (p.open ? ' · ' + beds + ' free' : ' · Closed') : shortId(p.id),
        priority:active || ((!narrow || !dense) && (building || unplaced)), order:active ? 0 : unplaced ? 1 : building ? 2 : 3,
        ink:unplaced ? '#a72133' : building ? '#006358' : '#102d38',
      }}
    })})
  }, [points, phase, selected, plan, data, narrow, dense])

  const links = useMemo(() => {
    if (citizen) return []
    const lookup = new Map(points.map(p => [p.id, [p.lon, p.lat]]))
    const current = plan ?? data.locked
    // A closed shelter or unassigned group has no link to highlight.
    const inspectingLink = current.assignments.some(([from, to]) =>
      to !== null && (selected === from || selected === to))
    return [current, alternative].flatMap((path, index) =>
      (path?.assignments ?? []).flatMap(([from, to]) => {
        if (!to || (index && destination(plan, from) === to)) return []
        const active = selected === from || selected === to
        if (dense && !active) return []
        const fixed = destination(data.locked,from)===to
        return [{
          coordinates: [lookup.get(from)!, lookup.get(to)!],
          properties: {
            from, to, alternative: !!index, width: active ? 4 : 3,
            opacity: inspectingLink && !active && !index ? .32 : 1,
            color: index ? '#ac5503' : fixed ? '#223f56' : active ? '#00544b' : '#138478',
          },
        }]
      }))
  }, [points, plan, data.locked, alternative, selected, citizen, dense])

  useEffect(() => {
    if (phase !== 'ready') return
    mapRef.current?.getSource<GeoJSONSource>('connections')?.setData({
      type: 'FeatureCollection',
      features: links.map(({coordinates, properties}) => ({
        type: 'Feature', geometry: {type: 'LineString', coordinates}, properties,
      })),
    })
  }, [links, phase])

  // Project targets alongside the map, or use the same schematic coordinates as the fallback lines.
  useLayoutEffect(() => {
    const layer = overlay.current
    if (!layer) return
    const map = phase === 'ready' ? mapRef.current : null
    const markers = layer.querySelectorAll<HTMLElement>('[data-pin]')
    const lines = layer.querySelectorAll<SVGLineElement>('line[data-from]')
    function update() {
      if (!layer) return
      const positions: Positions = map
        ? Object.fromEntries(points.map(p => [p.id, map.project([p.lon, p.lat])]))
        : schematic(points, layer.clientWidth, layer.clientHeight)
      for (const marker of markers) {
        const xy = positions[marker.dataset.pin!]
        if (xy) marker.style.transform = 'translate3d(' + xy.x + 'px,' + xy.y + 'px,0)'
      }
      for (const line of lines) {
        const a = positions[line.dataset.from!], b = positions[line.dataset.to!]
        if (!a || !b) continue
        line.setAttribute('x1', String(a.x))
        line.setAttribute('y1', String(a.y))
        line.setAttribute('x2', String(b.x))
        line.setAttribute('y2', String(b.y))
      }
    }
    update()
    if (map) {
      const subscription = map.on('render', update)
      return () => subscription.unsubscribe()
    }
    const observer = new ResizeObserver(update)
    observer.observe(layer)
    return () => observer.disconnect()
  }, [points, phase, plan, alternative, links])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (!map || phase !== 'ready') return
    const container = map.getContainer()
    let width = container.clientWidth, height = container.clientHeight
    const observer = new ResizeObserver(() => {
      if (width === container.clientWidth && height === container.clientHeight) return
      width = container.clientWidth
      height = container.clientHeight
      if (autoFit.current) fit()
      else map.resize()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [phase])

  useEffect(() => {
    if (!picking || phase !== 'ready') return
    const subscription = mapRef.current?.on('click', e => {
      const { lat, lng } = e.lngLat.wrap()
      pick({lat: +lat.toFixed(6), lon: +lng.toFixed(6)})
    })
    return () => subscription?.unsubscribe()
  }, [picking, phase, pick])

  function retry(next = style) {
    setPhase('loading')
    setStyle(next)
    setAttempt(n => n + 1)
  }
  const duration = reduced ? 0 : 220
  const streets = style === 'liberty'
  return <section ref={overlay} className={'map '+(picking?'picking ':'')+(dense?'dense ':'')+(phase!=='ready'?'schematic':'')} aria-label={hi?'दिल्ली का नक्शा':citizen?'Fictional location':'Delhi allocation map'}>
    <div ref={host} className={'absolute inset-0 ' + (phase !== 'ready' ? 'invisible' : '')}/>
    <div className="map-top">
      {!picking && <button className="expand" aria-label="Show list" onClick={expand}><List/>List</button>}
      <div className="map-info">
        {phase === 'ready' ? picking ? hi ? 'स्थान चुनें' : 'Choose a point' : <><MapPin/>Delhi, India</> :
          phase === 'loading' ? hi?'नक्शा खुल रहा है…':'Loading map…' :
          <><MapPinOff/>{hi?'नक्शा उपलब्ध नहीं है':citizen?'Map unavailable':'Map unavailable · Schematic'}<button aria-label={hi?'फिर कोशिश करें':'Retry map'} onClick={() => retry()}><RotateCw/></button></>}
        {picking && <button onClick={cancel}>{hi?'बंद करें':'Cancel'}</button>}
      </div>
    </div>
    <div className="controls">
      {phase === 'ready' && <>
        <button aria-label={hi?'बड़ा करें':'Zoom in'} onClick={() => { autoFit.current = false; mapRef.current?.zoomIn({ duration }) }}><Plus/></button>
        <button aria-label={hi?'छोटा करें':'Zoom out'} onClick={() => { autoFit.current = false; mapRef.current?.zoomOut({ duration }) }}><Minus/></button>
        {!citizen && <button aria-label="Fit all locations" title="Fit all locations" onClick={() => fit(duration)}><LocateFixed/></button>}
      </>}
      {!citizen && <button title={streets ? 'Light map' : 'Street map'} aria-label={streets ? 'Light map' : 'Street map'}
        aria-pressed={streets} onClick={() => retry(streets ? 'positron' : 'liberty')}><Layers/></button>}
    </div>
    {phase !== 'ready' && <svg className="links" width="100%" height="100%" aria-hidden="true">
      {links.map(({properties: link}) => {
        const coords = { 'data-from': link.from, 'data-to': link.to }
        return <motion.g key={link.from + ':' + link.to} initial={{ opacity: 0 }}
          animate={{ opacity: link.opacity }}
          transition={{ duration: reduced ? 0 : .38 }}>
          <line {...coords} stroke="white" strokeWidth={link.width + 2}/>
          <line {...coords} stroke={link.color} strokeWidth={link.width} strokeDasharray={link.alternative ? '6 4' : undefined}/>
        </motion.g>
      })}
    </svg>}
    {points.map(p => {
      const building = 'capacity' in p
      const unassigned = !building && destination(plan, p.id) === null
      const free = building ? remaining(data, plan, p) : 0
      const blocked = building && needsAccess && !p.accessible
      const arrived = !building && data.arrived.some(([id])=>id===p.id)
      const incoming = !building && !!destination(data.locked,p.id)
      const label = building ? p.name + (p.open ? ', ' + free + ' beds left' : ', closed') + (blocked ? ', no step-free access' : '') :
        'Group ' + p.id + ', ' + p.size + ' people' + (unassigned ? ', unassigned' : arrived ? ', on site' : incoming ? ', confirmed incoming' : '')
      return <button key={p.id} className={'pin ' + (building ? !p.open ? 'building closed' : blocked ? 'building blocked' : 'building' : unassigned ? 'unplaced' : arrived ? 'arrived' : incoming ? 'incoming' : '')}
        aria-pressed={p.id === selected} onClick={() => select(p.id)} disabled={picking}
        title={label} aria-label={label} data-pin={p.id}>
        <i key={building ? p.id : destination(plan,p.id) ?? 'waiting'}>{building ? blocked || !p.open ? <Ban/> : <House/> : arrived ? <Check/> : incoming ? <LockKeyhole/> : <span>{p.size>99?'99+':p.size}</span>}</i>
        {phase !== 'ready' && <b>{shortId(p.id)}{building && p.open && !dense && ' · '+free+' free'}</b>}
      </button>
    })}
    {!citizen && <div className="legend">
      <span><i/>Group size</span><span><House/>Shelter</span>
      {!!data.confirmed.length && <span><LockKeyhole/>Incoming</span>}
      {!!data.arrived.length && <span><Check/>On site</span>}
      {needsAccess && <span><Ban/>Closed or no step-free access</span>}
      {dense && !selected && <span>Select a marker to see connections</span>}
      {!!plan?.unassigned && <span><i className="diamond"/>Unassigned</span>}
      {!!(plan ?? data.locked).accommodated && <span><b/>Straight line</span>}
      {alternative && <span><b className="alt"/>Alternative</span>}
    </div>}
  </section>
}
