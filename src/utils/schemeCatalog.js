export const defaults = { search:'', state:'', category:'', governmentLevel:'', sorting:'name asc', page:1 }
export const changeFilter = (filters,key,value) => ({...filters,[key]:value,page:1})
export function query({sorting,page,search,state,category,governmentLevel}) {
  const [sort,order] = (sorting || '').split(' ')
  return new URLSearchParams(Object.entries({page,limit:12,sort,order,search:search.trim(),state,category,governmentLevel}).filter(([,v])=>v)).toString()
}
export const missing = 'Information not available. Please check the official government website.'
export const notice = 'Confirm eligibility and current application availability with the responsible government department.'
export const label = (options,id) => options.find(o=>o.id===id)?.label || id?.replaceAll('_',' ') || 'Unknown'
export function area(s,states) {
  return s.applicableStates?.length ? s.applicableStates.map(id=>label(states,id)).join(', ')
    : s.governmentLevel==='central' && Array.isArray(s.applicableStates) ? 'Nationwide scope · local conditions may apply' : 'Area unknown'
}
export function safe(value) {
  if (typeof value !== 'string') return null
  const input = value.trim()
  // Keep authority and hostname validation aligned with GovernmentScheme.parseWebUrl.
  const authority = /^https?:\/\/([^/?#:@%]+)(?::\d+)?(?=[/?#]|$)/i.exec(input)
  if (!authority || /[\s\\]/u.test(input) ||
      [...input].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null
  try {
    const url = new URL(input)
    const host = url.hostname.replace(/\.$/, '')
    if (url.username || url.password || !host.includes('.') || host.length > 253 ||
        !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return null
    if (/^[\d.]+$/.test(host) && authority[1] !== host) return null
    return url.href
  } catch { return null }
}
export const portal = s => safe(s.applicationUrl)
export const date = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleDateString('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}) : 'Unknown'
export const pageInRange = (page,totalPages)=>Math.max(1,Math.min(page,totalPages))
export const emptyKind = (total,f)=>total && (f.search.trim()||f.category||f.state||f.governmentLevel) ? 'filtered':'catalog'
