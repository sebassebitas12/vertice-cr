import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Cookie, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/client';

export const VERSION = '2026.12.15';
const storage = 'vc_preferences_v1';
const button = 'cursor-pointer rounded-xl border border-[var(--hairline)] px-4 py-2.5 font-semibold hover:border-[var(--accent)]';
const primary = 'accent-btn rounded-xl px-4 py-2.5 font-semibold disabled:opacity-50';
const panel = 'rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-5 space-y-4 text-sm';
const link = 'underline underline-offset-4 hover:text-[var(--accent)]';
export function PolicyLink() {
  return <a className={link} href="/privacidad" target="_blank" rel="noreferrer">Política de privacidad</a>;
}
export function CookieSettings() {
  return <button type="button" className={button} onClick={() => window.dispatchEvent(new Event('vc-configure'))}>Configurar cookies</button>;
}
function choice() {
  try { return localStorage.getItem(storage); } catch { return null; }
}
export function CookieNotice() {
  const [visible, show] = useState(() => !['yes','no'].includes(choice() ?? ''));
  const [details, expand] = useState(false);
  const [optional, select] = useState(choice() === 'yes');
  useEffect(() => {
    function open() { select(choice() === 'yes'); expand(true); show(true); }
    window.addEventListener('vc-configure', open);
    return () => window.removeEventListener('vc-configure', open);
  }, []);
  function save(value: boolean) {
    try { localStorage.setItem(storage, value ? 'yes' : 'no'); } catch { /* Sin almacenamiento persistente */ }
    window.dispatchEvent(new Event('vc-preferences'));
    show(false);
  }
  if (!visible) return null;
  return <aside aria-label="Preferencias de cookies" className={panel + ' fixed z-[100] inset-x-3 bottom-3 sm:left-6 sm:bottom-6 sm:right-auto max-w-lg max-h-[80dvh] overflow-auto shadow-2xl'}>
    <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Cookie size={20} className="text-[var(--accent)]"/> Cookies y preferencias</h2>
    <p>Usamos almacenamiento esencial para tu sesión, seguridad y carrito. Con tu permiso también recordamos el idioma, el tema y los ajustes de accesibilidad en este dispositivo. <a href="/cookies" target="_blank" rel="noreferrer" className={link}>Ver política</a></p>
    {details && <div className="space-y-3 border-y border-[var(--hairline)] py-3">
      <p>Esenciales · Siempre activas</p>
      <label className="flex gap-2"><input type="checkbox" checked={optional} onChange={e => select(e.target.checked)}/> Recordar mis preferencias (opcional)</label>
    </div>}
    <div className="flex gap-2 flex-wrap text-xs">
      <button className={button} onClick={() => save(false)}>Solo esenciales</button>
      <button className={button} onClick={() => save(true)}>Aceptar todas</button>
      {details ? <button className={primary} onClick={() => save(optional)}>Guardar selección</button> :
        <button className={link} onClick={() => expand(true)}>Personalizar</button>}
    </div>
  </aside>;
}

export function LegalChecks({privacy,terms,onPrivacy,onTerms}: {
  privacy:boolean; terms:boolean; onPrivacy:(v:boolean)=>void; onTerms:(v:boolean)=>void;
}) {
  return <div className="space-y-3 text-sm">
    <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" required checked={privacy} onChange={e=>onPrivacy(e.target.checked)}/>
      <span>Autorizo a Vértice CR a tratar mis datos para gestionar mi cuenta y solicitudes según la <PolicyLink />. <b className="text-[var(--accent)]">*</b></span></label>
    <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" required checked={terms} onChange={e=>onTerms(e.target.checked)}/>
      <span>Acepto los <a href="/terminos" target="_blank" rel="noreferrer" className={link}>términos y condiciones</a>. <b className="text-[var(--accent)]">*</b></span></label>
  </div>;
}
type Evidence = {id:string; doc_type:string; policy_version:string; revoked_at:string|null; accepted_at:string; resource_id:string|null; source:string};
type Status = {current:boolean; records:Evidence[]; version:string};
const names:Record<string,string> = {TERMS:'Términos',PRIVACY:'Privacidad',PHOTO_3D:'Fotos para vista 3D',MARKETING:'Ofertas por correo',VISION:'Análisis puntual de fotos',PURCHASE:'Compra'};
const post = (path:string, body:object) => apiRequest(path,{method:'POST',body:JSON.stringify(body)});
export function ConsentCenter({profile=false}:{profile?:boolean}) {
  const {user} = useAuth();
  return user ? <AccountConsent key={user.id} profile={profile}/> : null;
}
function AccountConsent({profile}:{profile:boolean}) {
  const {user,signOut} = useAuth();
  const {pathname} = useLocation();
  const [state,setState] = useState<Status>();
  const [error,fail] = useState('');
  const [busy,setBusy] = useState(false);
  const [privacy,setPrivacy] = useState(false);
  const [terms,setTerms] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const skip = !user || (!profile && ['/mi-perfil','/cuenta/perfil','/privacidad','/terminos','/cookies','/legal','/garantias'].includes(pathname));
  useEffect(() => {
    if (skip) return;
    let active = true;
    apiRequest<Status>('/me/legal').then(s=>{if(active) setState(s);}).catch(()=>{if(active) fail('No se pudieron cargar los permisos.');});
    return () => { active=false; };
  }, [user?.id,skip]);
  useEffect(()=>{ if (!skip && state && !state.current && !profile) modal.current?.showModal(); },[state,skip,profile]);
  async function update(action:string,id?:string) {
    setBusy(true); fail('');
    try {
      await post('/me/legal',{action,id,acceptTerms:terms,acceptPrivacy:privacy,policyVersion:VERSION});
      setState(await apiRequest<Status>('/me/legal'));
    } catch { fail('No pudimos guardar el cambio. Actualizá la página e intentá de nuevo.'); }
    finally { setBusy(false); }
  }
  if (skip || (!profile && (!state || state.current))) return null;
  const form = <div className={panel}>
    <h2 className="font-display font-bold text-lg flex gap-2 items-center"><ShieldCheck size={20}/> {state?.current?'Tus permisos':'Revisá las condiciones de tu cuenta'}</h2>
    {error && <p role="alert">{error}</p>}
    {state && !state.current && <>
      <p>Necesitamos tu confirmación para cotizar y comprar. Podés consultar tus datos y reclamos en Mi perfil.</p>
      <LegalChecks privacy={privacy} terms={terms} onPrivacy={setPrivacy} onTerms={setTerms}/>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={!terms||!privacy||busy} onClick={()=>update('accept')}>Confirmar</button>
      {!profile && <><a className={button} href="/mi-perfil#privacidad">Mi perfil</a><button className={button} onClick={()=>signOut()}>Cerrar sesión</button></>}</div>
    </>}
    {profile && state && <>
      <CookieSettings/>
      {!state.records.some(r=>r.doc_type==='MARKETING'&&!r.revoked_at&&r.policy_version===VERSION) &&
        <button className={button} disabled={busy} onClick={()=>update('marketing')}>Quiero recibir ofertas por correo (opcional)</button>}
      <p className="text-xs">Retirar un permiso detiene usos futuros. Los avisos de tus compras y cotizaciones siguen activos.</p>
      <ul className="max-h-64 overflow-auto divide-y divide-[var(--hairline)]">{state.records.map(r=><li key={r.id} className="py-2">
        <strong>{names[r.doc_type]}</strong> · {new Date(r.accepted_at).toLocaleDateString('es-CR')} · v{r.policy_version}
        {r.source==='legacy' && ' · Registro anterior sin verificar'}
        {r.resource_id && <span className="block break-all text-xs">Referencia {r.resource_id}</span>}
        {r.revoked_at ? ' · Retirado' : ['MARKETING','PHOTO_3D'].includes(r.doc_type) &&
          <button className={link+' ml-2'} disabled={busy} onClick={()=>update('revoke',r.id)}>Retirar permiso</button>}
      </li>)}</ul>
    </>}
  </div>;
  return profile ? form : <dialog className="m-auto w-[min(94vw,470px)] bg-transparent backdrop:bg-black/60" ref={modal} aria-label="Condiciones de la cuenta" onCancel={e=>e.preventDefault()}>{form}</dialog>;
}

type Claim = {id:string; message:string; created_at:string; response:string|null};
export function Claims({admin=false}:{admin?:boolean}) {
  const [rows,setRows] = useState<Claim[]>([]);
  const [message,notify] = useState('');
  const [busy,setBusy] = useState(false);
  const path=admin?'/admin/claims':'/me/claims';
  useEffect(()=>{void apiRequest<Claim[]>(path).then(setRows).catch(()=>notify('No pudimos cargar los reclamos.'));},[path]);
  function editor(id?:string) {
    return <form className="space-y-2" onSubmit={async e=>{
      e.preventDefault();
      const form=e.currentTarget;
      const text=String(new FormData(form).get('text')).trim();
      if(text.length<10){notify('Escribí al menos 10 caracteres.');return;}
      setBusy(true);
      try {
        const saved=await post(id?path+'/'+id+'/answer':path,id?{response:text}:{message:text}) as Claim;
        setRows(prev=>id?prev.map(r=>r.id===id?{...r,response:text}:r):[saved,...prev]);
        form.reset(); notify(id?'Respuesta publicada en el perfil.':'Reclamo recibido. Guardá el número de seguimiento.');
      } catch {notify('No pudimos confirmar el envío. Revisá el historial antes de reintentar.');}
      finally {setBusy(false);}
    }}>
      <label className="block">{id?'Respuesta':'Contanos qué ocurrió e indicá el código de pedido si corresponde'} <span className="text-[var(--accent)]">*</span>
        <textarea className="block mt-2 p-3 w-full rounded-xl bg-[var(--bg-canvas)] border border-[var(--hairline)]" name="text" required minLength={10} maxLength={1500} placeholder="Entre 10 y 1500 caracteres. No incluyás datos bancarios."/></label>
      <button className={primary} disabled={busy}>{id?'Responder':'Enviar reclamo'}</button>
    </form>;
  }
  return <section className={panel}>
    <h2 className="font-display text-lg font-bold">Reclamos y seguimiento</h2>
    {!admin && <><p>Este canal es gratuito. Consultá la respuesta aquí. Para solicitudes sobre datos personales el plazo es de cinco días hábiles.</p>{editor()}</>}
    <p role="status">{message}</p>
    {rows.map(row=><article key={row.id} className="border-t border-[var(--hairline)] space-y-2 pt-3 break-words">
      <p className="text-xs break-all">{new Date(row.created_at).toLocaleDateString('es-CR')} · {row.id}</p>
      <p>{row.message}</p>{row.response?<p><strong>Respuesta del taller</strong> {row.response}</p>:admin?editor(row.id):<strong>Recibido · Pendiente de respuesta</strong>}
    </article>)}
  </section>;
}
