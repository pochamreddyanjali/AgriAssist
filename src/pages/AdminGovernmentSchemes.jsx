import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import DashboardShell from '../components/DashboardShell';
import { API_BASE_URL } from '../config/api';
import { notifyAuthenticationChanged } from '../context/notificationAuth';
import { defaults, changeFilter, safe, label, area, date } from '../utils/schemeCatalog';
import { fields, required, draft, prepare, actions, canPublish, warning, status, statuses, adminQuery, message, raw } from '../utils/adminSchemes';
import './GovernmentSchemes.css';
import './AdminGovernmentSchemes.css';
const base = '/admin/schemes';
const initial = {
  ...defaults,
  status: ''
};
const choices = obj => Object.entries(obj).map(([id, label]) => ({
  id,
  label
}));
const verbs = {
  edit: 'Edit',
  verify: 'Verify and publish',
  inactive: 'Deactivate',
  expired: 'Mark expired',
  unverified: 'Clear verification',
  delete: 'Soft delete'
};
async function request(path, signal, method = 'GET', data) {
  const token = localStorage.getItem('token');
  try {
    const response = await axios({
      url: API_BASE_URL + path,
      method,
      data,
      signal,
      timeout: 15000,
      withCredentials: false,
      headers: {
        Authorization: 'Bearer ' + token
      }
    });
    if (!response.data?.success || localStorage.getItem('token') !== token) throw Error();
    return response.data;
  } catch (e) {
    if (!signal.aborted && token === localStorage.getItem('token')) {
      if (e.response?.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        notifyAuthenticationChanged();
      }
      if (e.response?.status === 403) window.dispatchEvent(new Event('agriassist:admin-denied'));
    }
    throw e;
  }
}
async function load(path, signal) {
  if (path === 'options') {
    const [{
      categories
    }, {
      states
    }] = await Promise.all(['categories', 'states'].map(k => request('/schemes/' + k, signal)));
    if (!Array.isArray(categories) || !Array.isArray(states)) throw Error();
    return {
      category: categories,
      state: states,
      status: choices(statuses),
      governmentLevel: choices({
        central: 'Central',
        state: 'State'
      }),
      sorting: choices({
        'name asc': 'Name A-Z',
        'name desc': 'Name Z-A',
        'updatedAt desc': 'Recently updated',
        'publishedAt desc': 'Recently published',
        'applicationDeadline asc': 'Deadline (unknown first)'
      }),
      'rule.landOwnership': choices({
        owner: 'Owner',
        tenant: 'Tenant',
        owner_or_tenant: 'Owner or tenant',
        no_requirement: 'No requirement'
      })
    };
  }
  const data = await request(path, signal);
  if (path.includes('?') ? !Array.isArray(data.schemes) || !data.pagination?.totalPages : !data.scheme?._id) throw Error();
  return data;
}
function useRead(path, revision = 0, delay = 0) {
  const [result, set] = useState(),
    [retry, again] = useState(0);
  const key = JSON.stringify([path, revision, retry]);
  useEffect(() => {
    if (!path) return;
    const c = new AbortController();
    const finish = r => {
      if (!c.signal.aborted) set({
        key,
        ...r
      });
    };
    const timer = setTimeout(() => load(path, c.signal).then(data => finish({
      data
    }), e => finish({
      error: message(e)
    })), delay);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [path, key, delay]);
  return {
    ...(result?.key === key ? result : {}),
    retry: () => again(n => n + 1)
  };
}
function Feedback({
  r
}) {
  return r.error ? <div role="alert">{r.error} <button onClick={r.retry}>Retry</button></div> : <p role="status">Loading...</p>;
}
function Options({
  list
}) {
  return list.map(x => <option key={x.id} value={x.id}>{x.label}</option>);
}
function Editor({
  s,
  options,
  save,
  dirty,
  busy
}) {
  const [f, set] = useState(() => draft(s)),
    [checked, check] = useState(false),
    [preview, show] = useState(false);
  const {
    body,
    errors,
    changed
  } = prepare(f, s, options);
  const change = (k, v) => {
    dirty(true);
    show(false);
    set({
      ...f,
      [k]: v
    });
  };
  function control([k, title, type, max, count]) {
    const id = 'field-' + k,
      error = checked && errors[k];
    const props = {
      id,
      value: f[k],
      required: required.includes(k),
      'aria-invalid': !!error,
      'aria-describedby': error ? id + '-err' : undefined,
      onChange: e => change(k, e.target.value)
    };
    return <div key={k} className="ags-field">
     {type === 'list' ? <fieldset><legend>{title}</legend>{f[k].map((v, i) => <div key={i}>
       <textarea aria-label={title + ' ' + (i + 1)} maxLength={max} value={v} onChange={e => change(k, f[k].map((x, j) => j === i ? e.target.value : x))} />
       <button type="button" aria-label={'Remove ' + title + ' ' + (i + 1)} onClick={() => change(k, f[k].filter((_, j) => i !== j))}>Remove</button>
     </div>)}<button type="button" disabled={f[k].length >= count} onClick={() => change(k, [...f[k], ''])}>Add entry<span className="ags-sr"> for {title}</span></button></fieldset> : <>
       <label htmlFor={id}>{title}{required.includes(k) ? ' *' : ''}</label>
       {type === 'choice' ? <select {...props}><option value="">Select...</option><Options list={options[k]} /></select> : type === 'states' ? <><select {...props} multiple size={4} onChange={e => change(k, Array.from(e.target.selectedOptions, o => o.value))}><Options list={options.state} /></select><button type="button" onClick={() => change(k, [])}>Clear selection</button></> : type === 'long' ? <textarea {...props} maxLength={max} /> : <input {...props} type={type} maxLength={max} min={type === 'number' ? 0 : undefined} step="any" />}
     </>}
     {error && <p id={id + '-err'} className="ags-error">{error}</p>}
   </div>;
  }
  return <form onSubmit={e => {
    e.preventDefault();
    check(true);
    if (!Object.keys(errors).length && changed.length) show(true);
  }}>
   <aside>{warning(s)}</aside><p>Required fields have an asterisk. Select one or more states for state schemes. An empty central selection means nationwide scope. Leave unknown details blank.</p>
   <fieldset disabled={busy}>{fields.filter(([k]) => !k.startsWith('rule.')).map(control)}
   <h3>Structured eligibility</h3>{fields.filter(([k]) => k.startsWith('rule.')).map(control)}
   {checked && Object.keys(errors).length > 0 && <p role="alert">Check the highlighted fields above.</p>}
   {!preview ? <button disabled={!changed.length}>Review changes</button> : <section><h3>Proposed changes</h3>
     {fields.filter(([, title]) => changed.includes(title)).map(([k, title]) => <p key={k}><b>{title}</b> {String(raw(body, k) ?? '') || 'Clear field'}</p>)}
     <p>{warning(s)}</p><button type="button" onClick={() => save(body)}>Confirm save</button></section>}
   </fieldset>
 </form>;
}
const metadata = [['lastVerifiedAt', 'Last verified'], ['verifiedBy', 'Verified by'], ['publishedAt', 'Published at'], ['updatedAt', 'Updated at'], ['updatedBy', 'Updated by'], ['createdAt', 'Created at'], ['createdBy', 'Created by'], ['deletedAt', 'Deleted at']];
function Review({
  s,
  options
}) {
  const missing = fields.filter(([k]) => raw(s, k) == null || raw(s, k).length === 0).filter(([k]) => k !== 'applicableStates' && !k.startsWith('rule.'));
  return <>
   <p>{status(s)} · {area(s, options.state)}</p>
   {missing.length > 0 && <aside>Missing information · {missing.map(([, t]) => t).join(', ')}</aside>}
   {[...fields, ...metadata].map(([k, title, type]) => {
      const val = raw(s, k),
        items = Array.isArray(val) ? val : val == null || val === '' ? [] : [val];
      return <section key={k}><h3>{title}</h3>{items.length ? items.map((x, i) => <p key={i}>{type === 'url' || k === 'sourceUrls' ? safe(x) ? <a href={safe(x)} target="_blank" rel="noopener noreferrer">{x} ↗</a> : 'Invalid link' : type === 'states' ? label(options.state, x) : type === 'choice' ? label(options[k], x) : type === 'date' || k.endsWith('At') ? new Date(x).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata'
          }) + ' IST' : x}</p>) : k === 'applicableStates' ? area(s, options.state) : 'Unknown'}</section>;
    })}
 </>;
}
function Workspace({
  selection,
  options,
  close,
  changed
}) {
  const [id, setId] = useState(selection.id),
    [mode, go] = useState(selection.mode),
    [rev, bump] = useState(0);
  const [reviewed, ack] = useState(false),
    [dirty, setDirty] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [note, tell] = useState('');
  const dialog = useRef(null),
    lock = useRef(null),
    heading = useRef(null);
  const path = id ? base + '/' + encodeURIComponent(id) : null;
  const r = useRead(path, rev),
    s = r.data?.scheme;
  const leave = () => !lock.current && (!dirty || window.confirm('Discard unsaved changes?'));
  useEffect(() => {
    const d = dialog.current,
      opener = document.activeElement;
    d.showModal();
    return () => {
      lock.current?.abort();
      d.close();
      if (opener?.isConnected) opener.focus();else document.getElementById('ags-add')?.focus();
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
    dialog.current.scrollTop = 0;
  }, [mode, rev]);
  useEffect(() => {
    if (!dirty) return;
    const warn = e => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const start = m => {
    go(m);
    ack(false);
    fail('');
    tell('');
  };
  async function submit(body) {
    if (lock.current || id && !actions(s).includes(mode) || mode === 'verify' && !canPublish(s, reviewed)) return;
    const c = new AbortController();
    lock.current = c;
    wait(true);
    fail('');
    const state = ['inactive', 'expired', 'unverified'].includes(mode);
    const suffix = state ? '/status' : mode === 'verify' ? '/verify' : '';
    try {
      const version = s ? '?expectedVersion=' + s.__v : '';
      const {
        scheme
      } = await request((path || base) + suffix + version, c.signal, mode === 'delete' ? 'DELETE' : mode === 'edit' ? 'PUT' : mode === 'add' ? 'POST' : 'PATCH', state ? {
        status: mode
      } : body);
      if (c.signal.aborted) return;
      if (!scheme?._id) throw Error();
      setDirty(false);
      setId(scheme._id);
      start('review');
      bump(n => n + 1);
      changed();
      tell('Saved · ' + status(scheme) + (scheme.status === 'unverified' && !scheme.deletedAt ? '. Review and verification required before publication.' : '.'));
    } catch (e) {
      if (!c.signal.aborted) {
        fail(message(e));
        ack(false);
        changed();
      }
    } finally {
      lock.current = null;
      if (!c.signal.aborted) wait(false);
    }
  }
  return <dialog ref={dialog} aria-labelledby="ags-title" onCancel={e => {
    e.preventDefault();
    if (leave()) close();
  }}>
   <button disabled={busy} onClick={() => {
      if (leave()) close();
    }}>Close</button>
   <h2 tabIndex={-1} ref={heading} id="ags-title">{mode === 'add' ? 'Add scheme' : (verbs[mode] || 'Review') + ' · ' + (s?.name || 'Scheme')}</h2>
   <p role="status">{note}</p>
   {id && !s ? <Feedback r={r} /> : mode === 'add' || mode === 'edit' && !s.deletedAt ? <Editor s={s} dirty={setDirty} options={options} busy={busy} save={submit} /> : <>
     <Review options={options} s={s} />
     {mode === 'review' ? <footer>{actions(s).map(a => <button key={a} onClick={() => start(a)}>{verbs[a]}</button>)}</footer> : actions(s).includes(mode) && <section>
       <h3>{verbs[mode]} · {s.name}</h3>
       {mode === 'verify' ? <><aside>Publication makes this scheme visible to farmers. Human review cannot guarantee eligibility or current application availability.</aside>
         {!canPublish(s, true) && <p>Add a gov.in or nic.in information source before publication.</p>}
         <label><input type="checkbox" checked={reviewed} disabled={busy} onChange={e => ack(e.target.checked)} /> I reviewed the official sources, scheme content and missing information.</label></> : <aside>This scheme will be hidden from farmers. {mode === 'delete' ? 'The record remains in the admin directory for review only. Restoration is unavailable.' : mode === 'unverified' ? 'Verification and publication metadata will be cleared.' : 'Scheme content will be retained.'}</aside>}
       <footer><button disabled={busy} onClick={() => start('review')}>Cancel</button><button disabled={busy || mode === 'verify' && !canPublish(s, reviewed)} onClick={() => submit()}>Confirm {verbs[mode].toLowerCase()}</button></footer>
     </section>}
   </>}
   {busy && <p role="status">Saving...</p>}
   {error && <div role="alert">{error} {id && <button onClick={() => {
        if (leave()) {
          setDirty(false);
          start('review');
          bump(n => n + 1);
        }
      }}>Reload record</button>}</div>}
 </dialog>;
}
function Directory({
  options
}) {
  const [f, set] = useState(initial),
    [selection, open] = useState(null),
    [rev, bump] = useState(0);
  const r = useRead(base + '?' + adminQuery(f), rev, f.search ? 300 : 0);
  const total = useRead(base + '?limit=1', rev);
  const {
    pagination: p,
    schemes
  } = r.data || {};
  const filter = k => e => set(changeFilter(f, k, e.target.value));
  const page = n => set({
    ...f,
    page: n
  });
  const filtered = f.search.trim() || f.status || f.category || f.state || f.governmentLevel;
  return <>
   <dl><div><dt>Total records, including soft-deleted</dt><dd>{total.data?.pagination.total ?? '—'}</dd></div></dl>{total.error && <Feedback r={total} />}
   <section className="gs-panel"><h2>Scheme directory</h2>
     <button id="ags-add" onClick={() => open({
        mode: 'add'
      })}>Add Scheme</button>
     <label>Search schemes<input type="search" maxLength={120} value={f.search} onChange={filter('search')} /></label>
     <div className="gs-fields">{Object.entries({
          category: 'Category',
          governmentLevel: 'Government level',
          state: 'State or territory',
          status: 'Recorded status',
          sorting: 'Sort by'
        }).map(([k, t]) => <label key={k}>{t}<select value={f[k]} onChange={filter(k)}>{k !== 'sorting' && <option value="">All</option>}<Options list={options[k]} /></select></label>)}</div>
     <button onClick={() => set(initial)}>Clear filters</button>
   </section>
   {!p ? <Feedback r={r} /> : <>
    <p role="status">{p.total} matching records · Includes soft-deleted records for review.</p>
    {p.page > p.totalPages ? <button onClick={() => page(1)}>Return to first page</button> : !schemes.length ? <p className="gs-panel">{filtered && total.data?.pagination.total !== 0 ? 'No records match these filters.' : 'The catalog is empty. Add a scheme to begin review.'}</p> : <>
    <div className="gs-grid">{schemes.map(s => <article className="gs-panel" key={s._id}>
      <small>{status(s)}</small><h3>{s.name}</h3>{s.shortName && <strong>{s.shortName}</strong>}
      <p>{label(options.category, s.category)} · {label(options.governmentLevel, s.governmentLevel)}</p><p>{area(s, options.state)}</p>
      <p>Last verified · {date(s.lastVerifiedAt)}<br />Updated · {date(s.updatedAt)}</p>
      <footer>{['review', ...(!s.deletedAt ? ['edit'] : [])].map(m => <button key={m} aria-label={m + ' ' + s.name} onClick={e => {
                e.currentTarget.focus();
                open({
                  mode: m,
                  id: s._id
                });
              }}>{m === 'review' ? 'Review' : 'Edit'}</button>)}</footer>
    </article>)}</div>
    <nav aria-label="Directory pages"><button disabled={p.page === 1} onClick={() => page(p.page - 1)}>Previous</button>Page {p.page} of {p.totalPages}<button disabled={p.page >= p.totalPages} onClick={() => page(p.page + 1)}>Next</button></nav>
    </>}
   </>}
   {selection && <Workspace selection={selection} options={options} close={() => open(null)} changed={() => bump(n => n + 1)} />}
 </>;
}
export default function AdminGovernmentSchemes() {
  const r = useRead('options');
  return <DashboardShell><main className="gs-page ags"><Link to="/admin/dashboard">← Admin Dashboard</Link>
   <header><small>ADMINISTRATION / FARM SUPPORT</small><h1>Manage Government Schemes</h1><p>Prepare scheme details, review official guidance and control what farmers see.</p></header>
   {r.data ? <Directory options={r.data} /> : <Feedback r={r} />}
 </main></DashboardShell>;
}
