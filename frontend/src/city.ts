import type {Snapshot, Shelter} from './api'

export const CITY = 'Delhi · 40 groups'
// Fictional points distributed across west, central, east and south Delhi.
// Interleaved sizes and uneven access keep arrival order meaningful.
const sites:[string,number,number,number][] = [
  ['Rohini',28.716,77.109,16],['Azadpur',28.709,77.175,12],['Timarpur',28.7,77.218,14],
  ['Shahdara',28.681,77.291,13],['Tilak Nagar',28.635,77.097,15],['Karol Bagh',28.655,77.189,13],
  ['Daryaganj',28.643,77.239,10],['Patparganj',28.621,77.291,15],['Dwarka',28.586,77.063,14],
  ['Naraina',28.61,77.143,12],['INA',28.574,77.211,14],['Kalkaji',28.545,77.259,11],
]
const points = [
  [731,81],[712,143],[731,185],[720,245],[699,314],[671,105],[679,159],[671,208],
  [664,266],[628,322],[611,85],[631,133],[637,166],[625,209],[612,257],[595,298],
  [566,99],[578,162],[555,199],[568,271],[694,72],[696,126],[688,191],[690,251],
  [657,315],[648,69],[654,146],[650,214],[638,269],[596,325],[598,115],[611,177],
  [599,211],[586,241],[565,308],[551,132],[542,175],[532,217],[536,289],[620,56],
]
export function city():Snapshot {
  const shelters:Shelter[] = sites.map(([name,lat,lon,beds],i)=>({
    id:'S'+(i+1), name, lat, lon, synthetic:true, accessible:i%3!==1, open:true,
    capacity:beds+3,occupied:2,reserved:0,buffer:1,
  }))
  const groups=points.map(([north,east],i)=>({
    id:'G'+(i+1), synthetic:true as const, lat:(28000+north)/1000, lon:(77000+east)/1000,
    label:'', size:[4,3,5,2,6][i%5], needs_access:i%4===0,
  }))
  return {groups,shelters,confirmed:[],arrived:[],departed:[]}
}
