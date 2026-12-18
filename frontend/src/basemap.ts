import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Point } from './api'

maplibregl.setWorkerUrl(workerUrl)

export function createMap(container: HTMLElement, points: Point[], style: string) {
  const bounds = new maplibregl.LngLatBounds()
  for (const p of points) bounds.extend([p.lon, p.lat])
  const map = new maplibregl.Map({
    container,
    style,
    bounds: points.length ? bounds : undefined,
    center: [77.216, 28.638], zoom: 13,
    fitBoundsOptions: frame(container),
    dragRotate: false,
    pitchWithRotate: false,
    maxPitch: 0,
    pixelRatio: Math.min(window.devicePixelRatio, 1.5),
    attributionControl: { compact: container.clientWidth < 620 },
  })
  map.touchZoomRotate.disableRotation()
  return map
}

export function frame({clientWidth: width, clientHeight: height}: HTMLElement) {
  const side = Math.min(170, width * .15)
  return { padding: {
    left: side, right: side,
    top: Math.min(86, height * .19), bottom: Math.min(110, height * .23),
  }, maxZoom: 15 }
}

// Draw below the operational labels, so their white halos mask crossing links.
export function addConnections(map: maplibregl.Map) {
  map.addSource('connections', { type: 'geojson', data: {type: 'FeatureCollection', features: []} })
  for (const alternative of [false, true]) {
    for (const casing of [true, false]) {
      map.addLayer({
        id: (alternative ? 'alternative' : 'current') + (casing ? '-casing' : '-stroke'),
        type: 'line', source: 'connections',
        filter: ['==', ['get', 'alternative'], alternative],
        paint: {
          'line-color': casing ? 'white' : ['get', 'color'],
          'line-width': ['+', ['get', 'width'], casing ? 2.25 : 0],
          'line-opacity': ['get', 'opacity'],
          ...(!casing && alternative ? { 'line-dasharray': [3, 2] } : {}),
        },
      })
    }
  }
}
