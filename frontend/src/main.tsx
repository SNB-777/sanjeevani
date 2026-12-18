import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HouseHeart } from 'lucide-react'
import './index.css'

function App() {
  return (
    <main className="grid min-h-dvh place-items-center bg-stone-50 px-6 text-center text-slate-900">
      <div>
        <HouseHeart aria-hidden="true" className="mx-auto mb-6 size-12 text-teal-700" strokeWidth={1.6} />
        <p className="text-sm font-semibold tracking-widest text-teal-800 uppercase">
          Delhi &middot; Cold-wave simulation
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-6xl">SANJEEVANI</h1>
        <p className="mx-auto mt-5 max-w-sm text-pretty text-slate-600">
          Shelter allocation demo in development. All scenarios are fictional.
          No live availability or dispatch.
        </p>
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
