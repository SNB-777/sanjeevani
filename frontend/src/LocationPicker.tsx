import { useEffect, useRef } from 'react'
import AllocationMap from './AllocationMap'
import type { Coordinates } from './Editor'
import { useCoordinator } from './simulation'

export function LocationPicker({pick, cancel}: {pick:(value:Coordinates)=>void; cancel:()=>void}) {
  const {data,page} = useCoordinator()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="location-picker" aria-label="Pick coordinates" onCancel={cancel}>
    <div className="eyebrow">Delhi simulation · Fictional locations only</div>
    <AllocationMap data={data} scenario={page} selected="" select={()=>{}} expand={()=>{}}
      picking pick={pick} cancel={cancel}/>
  </dialog>
}
