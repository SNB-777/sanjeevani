import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleCheck, MapPin, Sparkles, Send, TentTree, MessageCircle } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { cloud } from './api'
import { useCoordinator } from './simulation'
import { extractDraft, pendingReport, reportReference, simulationTime } from './reportState'
import type { Draft } from './reportState'
import type { Coordinates } from './Editor'
import AllocationMap from './AllocationMap'

const places = [
  {name:['Junction arch','चौराहे का मेहराब'], lat:28.6444,lon:77.216},
  {name:['Garden gate','बगीचे का द्वार'], lat:28.651,lon:77.237},
  {name:['Clock square','घंटाघर चौक'], lat:28.638,lon:77.225},
]
const examples = [
  ['Two people near the garden gate need blankets.', 'बगीचे के द्वार के पास दो लोगों को कंबल चाहिए।'],
  ['Junction arch ke paas 3 log hain, ek bachcha hai.', 'चौराहे के मेहराब के पास तीन लोग हैं, एक बच्चा है।'],
]
const initial = {size:'', children:'', elderly:'', access:'', wheelchair:'', blankets:'', landmark:'', other_needs:''}
const fields = {
  size:['People in total','कुल लोग'],children:['Children','बच्चे'],elderly:['Older people','बुज़ुर्ग'],
  access:['Step-free access','बिना सीढ़ी का रास्ता'],wheelchair:['Wheelchair','व्हीलचेयर'],blankets:['Blankets','कंबल'],
  landmark:['Landmark','पहचान की जगह'],other_needs:['Other needs','अन्य ज़रूरतें'],
}
const keys = Object.keys(initial) as (keyof typeof initial)[]
const tri = (v:boolean|null) => v == null ? '' : v ? 'yes' : 'no'
const validText = (value:string) => !/@|(?:\d[ .+()-]*){7}|https?:\/\//i.test(value)

function Suggestions({draft:d,hindi:h}:{draft:Draft;hindi:boolean}) {
  return <div className="suggestions" role="status">
    <b>{h?'AI के सुझाव जाँचें':'Check the AI suggestions'}</b>
    {(d.minimum!=null || d.maximum!=null) && <p>{h?'अनुमान':'Range'} · {d.minimum??'?'} – {d.maximum??'?'}</p>}
    {d.size==null && <p>{h?'सही संख्या दर्ज करें।':'Enter the exact total.'}</p>}
    {[d.count_quote,d.access_quote].map((v,i)=>v && <p key={i}>“{v}”</p>)}
    {d.missing.length>0 && <p>{h?'जानकारी नहीं है':'Missing'} · {d.missing.join(', ')}</p>}
    {d.contradictions.map((v,i)=><p key={i} className="red">{h?'विरोधाभास':'Conflict'} · {v}</p>)}
    {d.uncertainties.map((v,i)=><p key={i}>{h?'अनिश्चित':'Uncertain'} · {v}</p>)}
    {d.questions.map((v,i)=><p key={i}>{v}</p>)}
  </div>
}

export default function Citizen({hindi:h}:{hindi:boolean}) {
  const [version,restart] = useState(0)
  return <Journey key={version} hindi={h} reset={()=>restart(v=>v+1)}/>
}

function Journey({hindi:h,reset}:{hindi:boolean; reset:()=>void}) {
  const {shared,data,reports,page,reportAction,busy,setError} = useCoordinator()
  const [id,setId] = useState(()=>reportReference(reports))
  const [text,write] = useState('')
  const [values,setValues] = useState(initial)
  const [step,move] = useState(0)
  const [draft,suggest] = useState<Draft>()
  const [consent,allow] = useState(false)
  const [warning,warn] = useState('')
  const [loading,load] = useState(false)
  const [location,locate] = useState<Coordinates>()
  const [picking,pick] = useState(false)
  const [checked,check] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const reduced = useReducedMotion()
  const lang = h?1:0
  const unknown = h?'पता नहीं':'Unknown'
  const yes = h?'हाँ':'Yes', no = h?'नहीं':'No'
  const titles = h ? ['आज रात किसे आश्रय चाहिए?','विवरण जाँचें','वे कहाँ हैं?','भेजने से पहले जाँचें','रिपोर्ट दर्ज हो गई']
    : ['Who needs shelter tonight?','Check the details','Where are they?','Review your report','Report received']
  const labels = h ? ['संदेश','विवरण','स्थान','समीक्षा'] : ['Describe','Details','Location','Review']
  const place = places.find(p=>p===location)?.name[lang] ?? (h?'नक्शे पर चुना स्थान':'Point selected on the map')
  const invalid = [text,values.landmark,values.other_needs].some(v=>!validText(v))
  const conflict = values.size && +values.children + +values.elderly > +values.size
  useLayoutEffect(()=>{
    if (page === 'Citizen') {
      heading.current?.closest('.portal-body')?.scrollTo(0,0)
      heading.current?.focus({preventScroll:true})
    }
  },[step,page])

  function changeMessage(value:string) {
    write(value.replace(/[\r\n]+/g,' '))
    allow(false)
    warn('')
    if (draft) {suggest(undefined);setValues(initial)}
  }
  async function analyze() {
    if (!consent || loading || !validText(text)) return
    load(true)
    try {
      const d = await extractDraft(text,true)
      suggest(d)
      setValues({size:d.contradictions.length?'':String(d.size??''), children:String(d.children??''), elderly:String(d.elderly??''),
        access:tri(d.step_free),wheelchair:tri(d.wheelchair),blankets:tri(d.blankets),
        landmark:d.landmark??'',other_needs:d.other_needs??''})
    } catch (err) {
      warn(err instanceof Error && err.message==='quota' ? 'quota':'unavailable')
    } finally {
      load(false)
      move(1)
    }
  }
  function submit() {
    if (busy || !checked || !location || invalid || conflict || step!==3) return
    const form = new FormData()
    const payload = {...values,id,description:text.trim(),confirmed:'yes',time:simulationTime(reports.length),
      lat:String(location.lat),lon:String(location.lon)}
    for (const [k,v] of Object.entries(payload)) form.set(k,v)
    reportAction('add',{report:pendingReport(form)},reference=>{if(reference)setId(reference);move(4)})
  }
  const full = reports.length>=15
  return <div className="journey">
    {step<4 && <ol className="steps">{labels.map((label,i)=>
      <li key={i} aria-current={i===step?'step':undefined} className={i<=step?'reached':''}>
        <span>{i<step?<Check/>:i+1}</span>{label}
      </li>)}</ol>}
    <motion.div className="story" key={step} initial={{opacity:0,y:reduced?0:8}} animate={{opacity:1,y:0}} transition={{duration:.18}}>
      {step===0 && <TentTree className="hero-symbol"/>}
      {step===4 && <CircleCheck className="hero-symbol"/>}
      <h1 tabIndex={-1} ref={heading}>{titles[step]}</h1>
      {full && step<4 ? <p role="alert">{h?'इस अभ्यास में और रिपोर्ट नहीं ली जा सकतीं।':'This simulation has reached its report limit.'}</p> : <>
      {step===0 && <>
        <p>{h?'केवल काल्पनिक जानकारी दें। नाम, फ़ोन नंबर या निजी जानकारी न लिखें।':'Describe a fictional situation only. Leave out names, contact details and private information.'}</p>
        <label className="message-box">
          <textarea maxLength={160} readOnly={loading} value={text} onChange={e=>changeMessage(e.target.value)}
            aria-label={h?'काल्पनिक संदेश':'Fictional message'}
            placeholder={h?'आपने क्या देखा?':'What did you notice? Write in English, Hindi or Hinglish…'}/>
          <small>{text.length} / 160</small>
        </label>
        <fieldset disabled={loading}>
          <details><summary>{h?'उदाहरण चुनें':'Try a fictional example'}</summary>
            {examples.map((e,i)=><button className="example" key={i} onClick={()=>changeMessage(e[lang])}><MessageCircle/>{e[lang]}</button>)}
          </details>
          {cloud || shared ? <p className="hint">{h ? 'इस अभ्यास में AI सुझाव बंद हैं। विवरण खुद भरें।'
            : 'AI suggestions are disabled in this simulation. Enter details manually.'}</p> : <>
          <label className="consent"><input type="checkbox" checked={consent} onChange={e=>allow(e.target.checked)}/>
            {h?'यह काल्पनिक है। केवल यह संदेश Google Gemini को भेजने की अनुमति है।':'This is fictional. I agree to send only this message to Google Gemini for suggestions.'}</label>
          <button className="tool filled" onClick={analyze} disabled={!text.trim() || !consent || !validText(text)}>
            <Sparkles/>{loading ? h?'जाँच जारी है…':'Reading your message…' : h?'AI से सुझाव लें':'Suggest details with AI'}</button>
          </>}
          <button className={cloud || shared ? "tool filled" : "manual"} disabled={!validText(text)} onClick={()=>move(1)}>{h?'खुद विवरण भरें':'Enter details manually'}<ArrowRight/></button>
        </fieldset>
        {loading && <p role="status">{h?'कृपया प्रतीक्षा करें।':'Checking counts and needs. You can edit the suggestions.'}</p>}
        {!validText(text) && <p role="alert" className="red">{h?'संपर्क विवरण हटाएँ।':'Remove any links or contact details.'}</p>}
      </>}
      {step===1 && <form className="drawer" onSubmit={e=>{e.preventDefault();if(!invalid && !conflict)move(2)}}>
        {warning && <p role="alert" className="suggestions">{h?'AI उपलब्ध नहीं है। खुद जानकारी भरें।':(warning==='quota'?'AI quota reached.':'AI unavailable.')+' Enter details manually.'}</p>}
        {draft && <Suggestions draft={draft} hindi={h}/>}
        <p>{h?'कुल संख्या ज़रूरी है। बाकी जानकारी न हो तो खाली छोड़ें।':'Only the total is required. Leave anything uncertain unknown.'}</p>
        <div className="details-grid">{keys.map(k=>{
          const set = (v:string)=>setValues({...values,[k]:v})
          return <label key={k}>{fields[k][lang]}{k==='size'?' *':''}
            {['access','wheelchair','blankets'].includes(k) ?
              <select value={values[k]} onChange={e=>set(e.target.value)}><option value="">{unknown}</option>
                <option value="yes">{yes}</option><option value="no">{no}</option></select> :
              k==='landmark' || k==='other_needs' ?
                <input value={values[k]} maxLength={k==='landmark'?48:160} placeholder={unknown} onChange={e=>set(e.target.value)}/> :
                <input type="number" inputMode="numeric" required={k==='size'} min={k==='size'?1:0} max={10000}
                  value={values[k]} placeholder={k==='size'?'':unknown} onChange={e=>set(e.target.value)}/>}
          </label>
        })}</div>
        {conflict && <p role="alert" className="red">{h?'बच्चों और बुज़ुर्गों की संख्या कुल से अधिक है।':'Children and older people exceed the total.'}</p>}
        {invalid && <p role="alert" className="red">{h?'संपर्क विवरण हटाएँ।':'Remove any links or contact details.'}</p>}
        <button className="tool filled">{h?'स्थान चुनें':'Choose location'}<ArrowRight/></button>
      </form>}
      {step===2 && <>
        <p>{h?'काल्पनिक स्थान चुनें। आपके फ़ोन की लोकेशन नहीं ली जाएगी।':'Choose a fictional location. We never use your device location.'}</p>
        <div className="places">{places.map(p=><button key={p.name[0]} className="tool" aria-pressed={p===location}
          onClick={()=>{locate(p);pick(false)}}><MapPin/>{p.name[lang]}{p===location && <Check/>}</button>)}</div>
        {picking && page==='Citizen' ? <div className="citizen-map">
          <AllocationMap data={data} selected="" scenario="citizen" citizen={h?'hi':'en'} picking
            select={()=>{}} expand={()=>{}} pick={point=>{locate(point);pick(false)}} cancel={()=>pick(false)}/>
        </div> : <button className="manual" onClick={()=>pick(true)}>{h?'नक्शे पर चुनें':'Pick a point on the map'}</button>}
        {location && <p role="status">{h?'चुना गया':'Selected'} · {place}</p>}
        <button disabled={!location || picking} className="tool filled" onClick={()=>move(3)}>{h?'समीक्षा करें':'Review report'}<ArrowRight/></button>
      </>}
      {step===3 && <>
        {text && <blockquote>{text}</blockquote>}
        <dl><div><dt>{labels[2]}</dt><dd>{place}</dd></div>
          {keys.map(k=><div key={k}><dt>{fields[k][lang]}</dt><dd>{['access','wheelchair','blankets'].includes(k) && values[k] ?
            values[k]==='yes'?yes:no : values[k] || unknown}</dd></div>)}</dl>
        <label className="consent"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>
          {h?'मैंने काल्पनिक विवरण और स्थान जाँच लिए हैं।':'I checked the fictional details and location.'}</label>
        <button className="tool filled" disabled={!checked || !!busy} onClick={submit}><Send/>{busy?h?'भेज रहे हैं…':'Sending…':h?'रिपोर्ट भेजें':'Submit report'}</button>
      </>}
      {step>0 && step<4 && <button className="manual" disabled={!!busy} onClick={()=>{check(false);pick(false);setError('');move(step-1)}}><ArrowLeft/>{h?'पीछे':'Back'}</button>}
      {step===4 && <>
        <p>{h?'संदर्भ संख्या':'Your reference'} · <b>{id}</b></p>
        <p>{h?'समन्वयक इस रिपोर्ट की जाँच करेंगे।':'The coordinator can now review your report alongside other observations.'}</p>
        <button className="tool filled" onClick={reset}>{h?'नई रिपोर्ट':'Start another report'}</button>
      </>}
      </>}
    </motion.div>
    <p className="disclaimer">{h?'यह केवल एक अभ्यास है। कोई वास्तविक आपातकालीन सहायता नहीं भेजी जाती।':'Simulation only. No real emergency response is dispatched.'}</p>
  </div>
}
