import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Point } from './api'

maplibregl.setWorkerUrl(workerUrl)

export function createMap(container: HTMLElement, points: Point[]) {
  const bounds = new maplibregl.LngLatBounds()
  for (const p of points) bounds.extend([p.lon, p.lat])
  const map = new maplibregl.Map({
    container,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    bounds,
    fitBoundsOptions: {
      padding: container.clientWidth < 500
        ? { left: 40, right: 42, top: 84, bottom: 128 }
        : { left: 68, right: 75, top: 74, bottom: 128 },
      maxZoom: 15,
    },
    dragRotate: false,
    pitchWithRotate: false,
    maxPitch: 0,
    pixelRatio: Math.min(window.devicePixelRatio, 1.5),
    attributionControl: { compact: container.clientWidth < 620 },
  })
  map.touchZoomRotate.disableRotation()
  return map
}
