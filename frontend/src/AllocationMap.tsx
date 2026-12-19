import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Layers, List, MapPin, House, LocateFixed, MapPinOff, Minus, Plus, RotateCw } from 'lucide-react'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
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
    Math.max(30,height - 180) / (Math.max(...lats) - Math.min(...lats) || 1))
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
  const points = useMemo(() => citizen ? [] : [...data.groups, ...data.shelters], [data,citizen])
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
            'text-font':['Noto Sans Bold'], 'text-size':15, 'text-padding':5,
            'text-variable-anchor':['bottom','top','left','right'],
            'text-radial-offset':1.05, 'text-justify':'auto', 'text-max-width':10,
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
  }, [scenario, phase])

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
        id:p.id, label:building ? p.id + (p.open ? ' · ' + beds + ' free' : ' · Closed') : p.id,
        priority:active || building || unplaced, order:active ? 0 : unplaced ? 1 : building ? 2 : 3,
        ink:unplaced ? '#a72133' : building ? '#006358' : '#102d38',
      }}
    })})
  }, [points, phase, selected, plan, data])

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
        return [{
          coordinates: [lookup.get(from)!, lookup.get(to)!],
          properties: {
            from, to, alternative: !!index, width: active ? 2.8 : 2,
            opacity: inspectingLink && !active && !index ? .32 : 1,
            color: index ? '#ac5503' : active ? '#00544b' : '#138478',
          },
        }]
      }))
  }, [points, plan, data.locked, alternative, selected, citizen])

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
  }, [points, phase, plan, alternative])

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
  return <section ref={overlay} className={picking ? 'map picking' : 'map'} aria-label={hi?'दिल्ली का नक्शा':citizen?'Fictional location':'Delhi allocation map'}>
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
      const label = building ? p.name + (p.open ? ', ' + free + ' beds left' : ', closed') :
        'Group ' + p.id + ', ' + p.size + ' people' + (unassigned ? ', unassigned' : '')
      return <button key={p.id} className={'pin ' + (building ? p.open ? 'building' : 'building closed' : unassigned ? 'unplaced' : '')}
        aria-pressed={p.id === selected} onClick={() => select(p.id)} disabled={picking}
        title={label} aria-label={label} data-pin={p.id}>
        <i>{building && <House/>}</i>
        {phase !== 'ready' && <b>{p.id}</b>}
      </button>
    })}
    {!citizen && <div className="legend">
      <span><i/>Group</span><span><House/>Shelter</span>
      {!!plan?.unassigned && <span><i className="diamond"/>Unassigned</span>}
      {!!(plan ?? data.locked).accommodated && <span><b/>Straight line</span>}
      {alternative && <span><b className="alt"/>Alternative</span>}
    </div>}
  </section>
}
