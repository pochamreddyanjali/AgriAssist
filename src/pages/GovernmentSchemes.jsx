import {directoryPath,tabFilters,savedCount,currentSession,confirmation} from '../utils/schemeBookmarks'
import {useEffect,useRef,useState,useSyncExternalStore} from 'react'
import axios from 'axios'
import {afterProfileSave,criterionLabels,outcomeLabels,profileOverview,recommendationView,validSchemePage} from '../utils/schemeRecommendations'
import FarmingProfileDialog from '../components/FarmingProfileDialog'
import {Link} from 'react-router-dom'
import {API_BASE_URL} from '../config/api'
import {addAuthenticationChangeListener,notifyAuthenticationChanged} from '../context/notificationAuth'
import {defaults,changeFilter,missing,notice,label,area,safe,portal,date,pageInRange,emptyKind} from '../utils/schemeCatalog'
import './GovernmentSchemes.css'

const profilePath='/auth/farming-profile'
const tokenNow=()=>localStorage.getItem('token')
const icons={income_support:'₹',crop_insurance:'🛡',agricultural_credit:'🏦',subsidy:'🌱',irrigation:'💧',equipment_machinery:'🚜',soil_health:'🌿',renewable_energy:'☀',training_development:'📖',other:'🏛'}
const levels=[{id:'central',label:'Central'},{id:'state',label:'State'}]
const sorts=[['name asc','Name A–Z'],['name desc','Name Z–A'],['publishedAt desc','Recently published'],['updatedAt desc','Recently updated'],['applicationDeadline asc','Deadline (unknown first)']].map(([id,label])=>({id,label}))

function useResource(path,delay=0,revision=0) {
  const token=useSyncExternalStore(addAuthenticationChangeListener,tokenNow)
  const [attempt,setAttempt]=useState(0)
  const [result,setResult]=useState(null)
  useEffect(()=>{
    const controller=new AbortController()
    const current=()=>!controller.signal.aborted && tokenNow()===token
    const timer=setTimeout(async()=>{
      if(!path||!token||!current()) return
      const get=async suffix=>{
        const {data}=await axios.get(API_BASE_URL+(suffix===profilePath?suffix:'/schemes'+suffix),{
          signal:controller.signal, timeout:15000, withCredentials:false, headers:{Authorization:'Bearer '+token}
        })
        if(!data?.success) throw Error()
        return data
      }
      setResult(null)
      try {
        let data
        if(path==='metadata'){
          const [{summary},{categories},{states}]=await Promise.all(['/summary','/categories','/states'].map(get))
          if(!summary?.byGovernmentLevel||!Number.isInteger(summary.total)||!Array.isArray(categories)||!Array.isArray(states)) throw Error()
          data={summary,categories,states}
        } else {
          data=await get(path)
          if(path===profilePath){
            if(!data.farmingProfile || typeof data.farmingProfile!=='object' || Array.isArray(data.farmingProfile)) throw Error()
          }else if(path.startsWith('/recommendations?')){
            const params=new URLSearchParams(path.split('?')[1])
            if(!validSchemePage(data,Number(params.get('page')),Number(params.get('limit')))) throw Error()
          }else{
            if(path.startsWith("/bookmarks?") && savedCount(data)===null) throw Error()
            if(path.includes('?') ? !Array.isArray(data.schemes)||!data.pagination?.totalPages : !data.scheme) throw Error()
          }
        }
        if(current()) setResult({revision,path,attempt,token,data})
      } catch(e){
        if(!current()) return
        const error=e.response?.status||500
        if(error===401){localStorage.removeItem('token');localStorage.removeItem('user');notifyAuthenticationChanged()}
        else setResult({revision,path,attempt,token,error})
      }
    },delay)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[path,delay,token,attempt,revision])
  const valid=result?.revision===revision&&result.path===path&&result.attempt===attempt&&result.token===token
  return {...(valid?result:{}),retry:()=>setAttempt(n=>n+1)}
}

function Feedback({resource,subject}){
  return resource.error ? <div role="alert"><p>{resource.error===404&&subject==='scheme details'?'This scheme is no longer available.':resource.error===400?'Check your filters and use a letter or number in your search.':'Unable to load '+subject+'. Please try again.'}</p><button onClick={resource.retry}>Retry</button></div>:<p role="status">Loading {subject}…</p>
}
function External({url,children}){
  const href=safe(url)
  return href?<a href={href} target="_blank" rel="noopener noreferrer" aria-label={children+' (opens in a new tab)'}>{children} ↗</a>:null
}
function Classification({s,meta}){
  return <><small><span aria-hidden="true">{icons[s.category]} </span>{label(meta.categories,s.category)} · {label(levels,s.governmentLevel)}</small><p>{area(s,meta.states)}</p></>
}
function Recommendation({value,editProfile}){
  const info=recommendationView(value)
  const renderCriteria=items=><ul>{items.map(({key,status,explanation},i)=>
    <li key={key??i}><strong>{criterionLabels[status]}</strong> — {explanation}</li>
  )}</ul>
  return <section className="gs-recommendation" aria-label="Recommendation explanation">
    <strong className={'gs-outcome '+(info.outcome??'')}>
      {info.outcome==='potential_match'&&<span aria-hidden="true">✓ </span>}{info.label}
    </strong>
    {info.outcome==='potential_match'&&<p>Your available information matches the recorded criteria AgriAssist can check.</p>}
    {info.summary.length>0&&renderCriteria(info.summary)}
    {info.details.length>0&&<details><summary>More about this result</summary>{renderCriteria(info.details)}</details>}
    {info.profileMissing&&<p>Your farming profile is missing an answer used in this comparison.</p>}
    {info.profileMissing&&editProfile&&<button onClick={editProfile}>Edit Farming Profile</button>}
    {info.cropMissing&&<p>Confirm the crop requirement with the scheme authority or <Link to="/crops">review your active crops</Link>.</p>}
    {info.otherFarmerMissing&&<p>Further farmer information is needed. Check the official requirements.</p>}
    {info.schemeMissing&&<p>The directory needs more structured scheme information. Check the scheme details or official website.</p>}
    {info.unresolved&&<p>Some criteria need confirmation from the scheme authority.</p>}
  </section>
}

function ProfileOverview({resource,states,edit}){
  const profile=resource.data&&profileOverview(resource.data.farmingProfile,states)
  return <section className="gs-panel gs-profile-overview">
    <h2>Farming Profile</h2>
    <p>Your self-declared answers help identify potentially relevant schemes. Official eligibility depends on the scheme authority.</p>
    {profile?<><dl>{profile.fields.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {profile.empty&&<p>You haven’t added any farming profile information yet.</p>}</>:<Feedback resource={resource} subject="farming profile"/>}
    <button onClick={edit}>Edit Farming Profile</button>
  </section>
}

function Details({id,meta,close,bookmark,revision,feedback,recommendation}){
  const ref=useRef(null)
  const resource=useResource('/'+encodeURIComponent(id),0,revision)
  const s=resource.data?.scheme
  const sources=s?.sourceUrls?.filter(safe)||[]
  useEffect(()=>{
    const dialog=ref.current
    const opener=document.activeElement
    dialog.showModal()
    return ()=>{dialog.close();if(opener?.isConnected)opener.focus();else document.querySelector(".gs-tabs [aria-pressed=true]")?.focus()}
  },[])
  return <dialog ref={ref} aria-labelledby="gs-title" onCancel={e=>{e.preventDefault();close(resource.error===404)}}>
    <button onClick={()=>close(resource.error===404)}>Close details</button>
    {feedback}<h2 id="gs-title">{s?.name||'Scheme details'}</h2>
    {!s?<Feedback resource={resource} subject="scheme details"/>:<>
      {s.shortName&&<strong>{s.shortName}</strong>}
      <Classification s={s} meta={meta}/>
      {bookmark(s)}<aside>{notice}</aside>
      {recommendation&&<Recommendation value={recommendation}/>}
      {[['Overview',s.description],['Department',s.department],['Benefits',s.benefits],['Eligibility criteria',s.eligibility],['Required documents',s.requiredDocuments],['Application process',s.applicationProcess],['Helpline',s.helpline]].map(([title,value])=><section key={title}><h3>{title}</h3>{Array.isArray(value)&&value.length?<ul>{value.map((v,i)=><li key={i}>{v}</li>)}</ul>:<p>{value?.length?value:missing}</p>}</section>)}
      {Object.entries(s.eligibilityRules||{}).filter(([,v])=>v!=null&&(!Array.isArray(v)||v.length)).map(([key,v])=><p key={key}><b>{({applicableStates:'States in eligibility criteria',applicableCrops:'Crops',minLandholdingHectares:'Minimum area (ha)',maxLandholdingHectares:'Maximum area (ha)',farmerCategories:'Farmer categories',landOwnership:'Land ownership'})[key]}</b> · {Array.isArray(v)?v.map(x=>key==='applicableStates'?label(meta.states,x):x).join(', '):String(v).replaceAll('_',' ')}</p>)}
      <h3>Application dates</h3><p>Start · {date(s.applicationStartDate)}<br/>Deadline · {date(s.applicationDeadline)}</p>
      <h3>Official website</h3>{safe(s.officialWebsite)?<External url={s.officialWebsite}>Official website</External>:missing}
      <h3>Application portal</h3>{portal(s)?<External url={portal(s)}>Official application portal</External>:missing}
      <h3>Information sources</h3>{sources.length?sources.map((v,i)=><p key={i}><External url={v}>{'Source '+(i+1)+' · '+new URL(v).hostname}</External></p>):missing}
      <p>Last verified · {date(s.lastVerifiedAt)}</p>
    </>}
  </dialog>
}

function Catalog({meta,refresh,session}){
  const [profileOpen,setProfileOpen]=useState(false)
  const [filters,set]=useState(defaults)
  const [id,select]=useState(null)
  const [view,show]=useState('all')
  const saved=view==='saved'
  const recommended=view==='recommended'
  const [profileRevision,bumpProfile]=useState(0)
  const [revision,bump]=useState(0)
  const [pending,wait]=useState(null)
  const [result,tell]=useState(null)
  const lock=useRef(null)
  useEffect(()=>()=>lock.current?.abort(),[])
  const list=useResource(directoryPath(view,filters),filters.search?300:0,revision)
  const profile=useResource(recommended?profilePath:null,0,profileRevision)
  const counter=useResource(saved?null:'/bookmarks?limit=1',0,revision)
  const count=savedCount((saved?list:counter).data)
  const tab=(next,reset=false)=>{
    if(view===next)return
    if(next==='recommended'){
      bump(n=>n+1)
      bumpProfile(n=>n+1)
    }
    show(next); set(tabFilters(reset?defaults:filters,next));tell(null)
  }
  const editProfile=event=>{event.currentTarget.focus();setProfileOpen(true)}
  const profileSaved=()=>{
    bumpProfile(value=>value+1)
    if(recommended){
      set(afterProfileSave)
      bump(value=>value+1)
    }
  }
  const feedback=result&&<p role={result.error?'alert':'status'}>{result.text}</p>
  async function toggle(s){
    if(lock.current||tokenNow()!==session)return
    const controller=new AbortController()
    const current=()=>currentSession(session,tokenNow(),controller.signal)
    lock.current=controller;wait(s._id);tell(null)
    try{
      const {data}=await axios({
        url:API_BASE_URL+'/schemes/'+encodeURIComponent(s._id)+'/bookmark',
        method:s.bookmarked?'DELETE':'POST',signal:controller.signal,timeout:15000,
        withCredentials:false,headers:{Authorization:'Bearer '+session}
      })
      if(current())tell({text:confirmation(data,s.bookmarked)})
    }catch(e){
      if(!current())return
      if(e.response?.status===401){
        localStorage.removeItem('token');localStorage.removeItem('user');notifyAuthenticationChanged()
      }else tell({error:true,text:e.response?.status===404?'This scheme is no longer available.':'Could not confirm the bookmark change. Check its status and try again.'})
    }finally{
      lock.current=null
      if(current()){wait(null);bump(n=>n+1)}
    }
  }
  const bookmark=s=><button className="gs-bookmark" aria-label={(s.bookmarked?'Remove bookmark for ':'Save scheme ')+s.name}
    aria-pressed={s.bookmarked} disabled={!!pending} onClick={()=>toggle(s)}>
    <svg aria-hidden="true" width="18" height="20" viewBox="0 0 20 24" fill={s.bookmarked?'currentColor':'none'} stroke="currentColor" strokeWidth="2"><path d="M4 3h12v18l-6-4-6 4z"/></svg>
    {pending===s._id?'Updating...':s.bookmarked?'Saved':'Save'}
  </button>
  const {schemes,pagination:p}=list.data||{}
  const change=k=>e=>set(changeFilter(filters,k,e.target.value))
  const page=n=>set({...filters,page:pageInRange(n,p.totalPages)})
  const clear=()=>set(tabFilters(defaults,view))
  const subject=recommended?'recommendations':saved?'saved schemes':'scheme directory'
  const selectedRecommendation=recommended?schemes?.find(s=>s._id===id)?.recommendation:null
  const {total,byGovernmentLevel}=meta.summary
  return <>
    <dl>{[['Published schemes',total],['Central schemes',byGovernmentLevel.central],['State schemes',byGovernmentLevel.state]].map(([t,n])=><div key={t}><dt>{t}</dt><dd>{n??'—'}</dd></div>)}</dl>
    <div className="gs-tabs" role="group" aria-label="Scheme directories">
      <button aria-pressed={view==='all'} onClick={()=>tab('all')}>All Schemes</button>
      <button aria-pressed={saved} onClick={()=>tab('saved')}>Saved Schemes ({count??'—'})</button>
      <button aria-pressed={recommended} onClick={()=>tab('recommended')}>Recommended for You</button>
      {!recommended&&<button onClick={editProfile}>Farming Profile</button>}
    </div>
    {!saved&&counter.error&&<Feedback resource={counter} subject="saved count"/>}
    {!id&&feedback}
    {recommended&&<ProfileOverview resource={profile} states={meta.states} edit={editProfile}/>}
    <section className="gs-panel"><h2>Find farm support</h2>
      <label>Search schemes<input type="search" maxLength={120} placeholder="Search by name or keyword" value={filters.search} onChange={change('search')}/></label>
      <div className="gs-fields">{[['state','State or union territory',meta.states,'All states and territories'],['category','Category',meta.categories,'All categories'],['governmentLevel','Government level',levels,'All levels'],['sorting','Sort by',recommended?sorts:saved?[{id:'savedAt desc',label:'Recently saved'},{id:'savedAt asc',label:'Earliest saved'},...sorts]:sorts,recommended?'Recommendation priority':null]].map(([key,t,opts,all])=><label key={key}>{t}<select value={filters[key]} onChange={change(key)}>{all&&<option value="">{all}</option>}{opts.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>)}</div>
      {recommended&&<label>Recommendation outcome
        <select value={filters.outcome??''} onChange={change('outcome')}>
          <option value="">All outcomes</option>
          {Object.entries(outcomeLabels).map(([key,text])=><option key={key} value={key}>{text}</option>)}
        </select>
      </label>}
      <button onClick={clear}>Clear filters</button>
      {recommended&&<button className="gs-refresh" onClick={list.retry}>Refresh recommendations</button>}
    </section>
    <h2>{recommended?'Recommended for You':saved?'Saved Schemes':'Scheme directory'}</h2>
    {recommended&&<aside>{typeof list.data?.notice==='string'&&list.data.notice.trim()?list.data.notice:notice}</aside>}
    {saved&&list.data?.hasUnavailable&&<p>Some saved schemes are currently unavailable. Your bookmarks are retained.</p>}
    {!p?<Feedback resource={list} subject={subject}/>:saved&&count===0?<section className="gs-panel gs-empty"><p>{list.data.hasUnavailable?"No saved schemes are currently visible.":"No saved schemes yet. Bookmark government schemes to access them here later."}</p><button onClick={()=>tab('all',true)}>Explore Schemes</button></section>:filters.page>p.totalPages?<section className="gs-panel"><p>This page is no longer available.</p><button onClick={()=>page(1)}>Return to first page</button></section>:!schemes.length?<section className="gs-panel gs-empty" role="status"><span aria-hidden="true">🌱</span>{(recommended?total===0:emptyKind(saved?count:total,filters)==='catalog')?<><h3>No government schemes are currently available.</h3><p>Verified schemes will appear once published.</p></>:<><h3>{recommended&&filters.outcome==='potential_match'?'No potential matches under these filters.':'No schemes match your filters.'}</h3><button onClick={clear}>Clear filters</button></>}</section>:<>
      <p role="status">{p.total} matching schemes</p><div className="gs-grid">{schemes.map(s=><article key={s._id} className="gs-panel">
        <Classification s={s} meta={meta}/><h3>{s.name}</h3>{s.shortName&&<strong>{s.shortName}</strong>}
        <p>{s.shortDescription||s.description||missing}</p>{s.lastVerifiedAt&&<p>Last verified · {date(s.lastVerifiedAt)}</p>}
        {recommended&&<Recommendation value={s.recommendation} editProfile={editProfile}/>}
        <footer>{bookmark(s)}<button aria-label={'View details for '+s.name} onClick={e=>{e.currentTarget.focus();select(s._id)}}>View details</button><External url={s.officialWebsite}>Official website</External>{recommended&&<External url={portal(s)}>Official application portal</External>}</footer>
      </article>)}</div>
      <nav aria-label="Scheme pages"><button disabled={p.page<=1} onClick={()=>page(p.page-1)}>Previous</button> Page {p.page} of {p.totalPages} <button disabled={p.page>=p.totalPages} onClick={()=>page(p.page+1)}>Next</button></nav>
    </>}
    {id&&<Details recommendation={selectedRecommendation} bookmark={bookmark} feedback={feedback} revision={revision} id={id} meta={meta} close={gone=>{select(null);if(gone)refresh()}}/>}
    {profileOpen&&<FarmingProfileDialog onSaved={profileSaved} session={session} states={meta.states} close={()=>setProfileOpen(false)}/>}
  </>
}
export default function GovernmentSchemes(){
  const meta=useResource('metadata')
  return <main className="gs-page"><Link to="/dashboard">← Dashboard</Link>
    <header><small>AGRIASSIST / FARM SUPPORT</small><h1>Government Schemes</h1><p>Explore central and state programmes for your farm.<br/>{notice}</p></header>
    {meta.data?<Catalog key={meta.token} session={meta.token} meta={meta.data} refresh={meta.retry}/>:<Feedback resource={meta} subject="directory overview and filters"/>}
  </main>
}
