/* Laboratory Ledgers — app logic
   Data lives in Supabase (see supabase/schema.sql). A copy is cached on the device so the
   ledgers open without internet; changes made offline wait in an outbox and sync later. */
'use strict';
(() => {
const SB_URL = 'https://fdfezzqqzdqoxbkweffo.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZkZmV6enFxemRxb3hia3dlZmZvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyNTU2MTcsImV4cCI6MjExMTgzMTYxN30.VippVTQv1sUvDT36VPgmgA87w7srEnhac519sxdwPyY';

/* ---------- ledger definitions ---------- */
const CATS = ['Chemicals', 'Equipment', 'Apparatus', 'Other'];
const L = {
 logbook:{code:'A',name:'Logbook',title:'A: LOGBOOK',sheet:'Logbook',dk:'date',main:'planned',
  lede:'Daily record of planned and completed practical activities in the laboratory.',
  fields:[{k:'date',l:'Date',t:'date',req:1},{k:'planned',l:'Planned practical activities',t:'area',req:1,full:1},{k:'completed',l:'Completed practical activities',t:'area',full:1},{k:'hours',l:'Duration (hours)',t:'num'},{k:'remark',l:'Remark',t:'text'}]},
 procurement:{code:'B',name:'Procurement',title:'B: PROCUREMENT LEDGER',sheet:'Procurement',dk:'date',main:'item',
  lede:'Requisitions for chemicals, equipment and apparatus. Sub-totals and totals are calculated for you.',
  fields:[{k:'date',l:'Date',t:'date',req:1},{k:'category',l:'Category',t:'sel',o:CATS,req:1},{k:'item',l:'Description of item (specifications)',t:'text',req:1,full:1},{k:'qty',l:'Quantity',t:'num',req:1},{k:'unit',l:'Unit of measure',t:'list'},{k:'cost',l:'Estimated unit cost (TZS)',t:'num'},{k:'remark',l:'Remark / Date required',t:'text'}]},
 inspection:{code:'C',name:'Inspection',title:'C: APPARATUS, EQUIPMENT AND CHEMICALS INSPECTION LEDGER',sheet:'Inspection',dk:'date',main:'item',
  lede:'Goods checked on delivery: what was accepted, what was rejected and why.',
  fields:[{k:'date',l:'Date',t:'date',req:1},{k:'item',l:'Description of item (specifications)',t:'text',req:1,full:1},{k:'unit',l:'Unit of measure',t:'list'},{k:'qty',l:'Quantity delivered',t:'num',req:1},{k:'accepted',l:'Quantity accepted',t:'num'},{k:'rejected',l:'Quantity rejected',t:'num'},{k:'remarks',l:'Remarks / reason for rejection',t:'text',full:1}]},
 store:{code:'D',name:'Store',title:'D. STORE LEDGER',sheet:'Store',dk:'date',main:'article',
  lede:'Receipts and issues for each article. Running balances are worked out per article, and each article prints on its own folio.',
  fields:[{k:'date',l:'Date',t:'date',req:1},{k:'article',l:'Article / designation',t:'list',req:1},{k:'folio',l:'Folio No.',t:'text'},{k:'unit',l:'Unit of issue / receipt',t:'list'},{k:'model',l:'Model / size / type',t:'text'},{k:'voucher',l:'Receipt / issue voucher No.',t:'text'},{k:'party',l:'From whom received / to whom issued',t:'text'},{k:'receipt',l:'Quantity received',t:'num'},{k:'issued',l:'Quantity issued',t:'num'},{k:'remarks',l:'Remarks',t:'text'}]},
 loan:{code:'E',name:'Loan / Issuing',title:'E. LOAN LEDGER / ISSUING LEDGER',sheet:'Loans',dk:'dateOut',main:'item',land:1,
  lede:'Items borrowed or issued out of the laboratory, and when they came back.',
  fields:[{k:'dateOut',l:'Date of borrowing / issuing',t:'date',req:1},{k:'item',l:'Description of item (specifications)',t:'text',req:1,full:1},{k:'qty',l:'Quantity',t:'num'},{k:'borrower',l:'Name of borrower / recipient',t:'list',req:1},{k:'manager',l:'Name of laboratory manager',t:'list'},{k:'dateBack',l:'Date of returning',t:'date'},{k:'comments',l:'Comments of laboratory manager',t:'text',full:1}]},
 broken:{code:'F',name:'Malfunction & Broken',title:'F. MALFUNCTION AND BROKEN APPARATUS & EQUIPMENT LEDGER',sheet:'Breakages',dk:'date',main:'item',land:1,
  lede:'Apparatus and equipment that were damaged or broken, and who was involved.',
  fields:[{k:'date',l:'Date of event',t:'date',req:1},{k:'item',l:'Description of item (specifications)',t:'text',req:1,full:1},{k:'qty',l:'Quantity',t:'num',req:1},{k:'kind',l:'Damaged or broken',t:'sel',o:['Damaged','Broken'],req:1},{k:'person',l:'Name of person involved',t:'text'},{k:'comments',l:'Comments by laboratory manager',t:'text',full:1}]},
 stock:{code:'G',name:'Stock-taking',title:'G. STOCK-TAKING LEDGER',calc:1,
  lede:'Worked out automatically from the Store ledger: total received, total issued and balance for every article as at the stock-taking date.'}
};
const KEYS = ['logbook','procurement','inspection','store','loan','broken'];
const DEF_SET = {hdr1:"PRESIDENT'S OFFICE",hdr2:'REGIONAL ADMINISTRATION AND LOCAL GOVERNMENT',school:'',pecode:'',currency:'TZS'};

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {const r = Math.random()*16|0; return (c === 'x' ? r : (r&3|8)).toString(16)}));
const num = v => {if (v === '' || v == null) return null; const n = Number(String(v).replace(/,/g,'').trim()); return isFinite(n) ? n : null};
const money = n => n == null ? '' : Math.round(n).toLocaleString('en-US');
const qn = n => n == null ? '' : (Math.round(n*100)/100).toLocaleString('en-US');
const pad2 = n => String(n).padStart(2,'0');
const isoOf = d => d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
const today = () => isoOf(new Date());
function fd(iso){if(!iso)return '';const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);return m?`${m[3]}/${m[2]}/${m[1]}`:iso}
function fdt(ts){if(!ts)return '';const d=new Date(ts);return fd(isoOf(d))+' '+pad2(d.getHours())+':'+pad2(d.getMinutes())}
const lget = k => {try{return localStorage.getItem(k)}catch(e){return null}};
const lset = (k,v) => {try{localStorage.setItem(k,v)}catch(e){}};
const nk = s => String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const norm = s => String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const errText = e => (e && (e.message || e.error_description || e.msg)) || String(e || 'Something went wrong');
const isNetErr = e => !navigator.onLine || /fetch|network|Load failed|timeout/i.test(errText(e));

/* ---------- state ---------- */
/* password rule set in Supabase (Authentication → Email): 8+ characters with letters and digits; sign-in still accepts older passwords */
const weakPw=p=>p.length<8||!/[A-Za-z]/.test(p)||!/[0-9]/.test(p);
const sb = window.supabase.createClient(SB_URL, SB_KEY, {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true}});
let ME = null, MEM = null, SCHOOL = null, MEMBERS = [];
let S = {set:{...DEF_SET}, labs:[], data:{}};
let cur = lget('ll.cur') || '', view = lget('ll.view') || 'home', mode = 'entries';
let flt = {q:'',from:'',to:'',art:'',cat:'',blank:0,blankOnly:false};
let outbox = [], syncing = false, channel = null, recovering = false, atSignIn = false;
const canWrite = () => MEM && MEM.active && (MEM.role === 'admin' || MEM.role === 'staff');
const isAdmin = () => MEM && MEM.active && MEM.role === 'admin';
const lab = () => S.labs.find(l => l.id === cur) || S.labs[0] || {id:'',name:'',dept:'',sup:'',mgr:''};
function rows(key, labId = cur){S.data[labId] = S.data[labId] || {}; return S.data[labId][key] = S.data[labId][key] || []}
const memberName = id => {const m = MEMBERS.find(x => x.user_id === id); return m ? (m.full_name || m.email) : ''};

/* ---------- gate screens (sign in, onboarding) ---------- */
function gate(html){$('#app').classList.add('hidden');const g=$('#gate');g.classList.remove('hidden');g.innerHTML=html}
function showApp(){$('#gate').classList.add('hidden');$('#app').classList.remove('hidden')}
function signInScreen(tab='in', note=''){atSignIn=true;
 const t = {in:'Sign in', up:'Create an account', forgot:'Reset your password'}[tab];
 gate(`<div class="box"><h1>Laboratory Ledgers</h1><p class="lede" style="margin-bottom:6px">${esc(t)}</p>
 ${note?`<p class="msg">${esc(note)}</p>`:''}<p class="msg err hidden" id="gErr"></p>
 <form id="gForm">
  ${tab==='up'?'<label>Full name<input id="gName" autocomplete="name" required></label>':''}
  <label>Email<input id="gEmail" type="email" autocomplete="email" required value="${esc(lget('ll.email')||'')}"></label>
  ${tab!=='forgot'?`<label>Password<input id="gPass" type="password" minlength="8" autocomplete="${tab==='up'?'new-password':'current-password'}" required></label>`:''}
  <button class="btn pri" id="gGo">${tab==='in'?'Sign in':tab==='up'?'Create account':'Send reset link'}</button>
 </form>
 <div class="links">${tab!=='in'?'<button data-t="in">I have an account — sign in</button>':''}${tab!=='up'?'<button data-t="up">New here? Create an account</button>':''}${tab!=='forgot'?'<button data-t="forgot">Forgot password?</button>':''}</div></div>`);
 document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => signInScreen(b.dataset.t));
 $('#gForm').onsubmit = async e => {e.preventDefault();const err=$('#gErr');err.classList.add('hidden');const go=$('#gGo');go.disabled=true;
  const email=$('#gEmail').value.trim();lset('ll.email',email);
  try{
   if(tab==='in'){const {error}=await sb.auth.signInWithPassword({email,password:$('#gPass').value});if(error)throw error}
   else if(tab==='up'){if(weakPw($('#gPass').value))throw new Error('The password must have at least 8 characters, including letters and numbers.');const {data,error}=await sb.auth.signUp({email,password:$('#gPass').value,options:{data:{full_name:$('#gName').value.trim()},emailRedirectTo:location.origin}});if(error)throw error;
     if(!data.session){signInScreen('in','Account created. Open the confirmation email we sent to '+email+', then sign in here.');return}}
   else{const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin});if(error)throw error;signInScreen('in','If that email has an account, a reset link is on its way. Check your inbox (and spam).');return}
  }catch(ex){err.textContent=/Invalid login/i.test(errText(ex))?'Email or password is not correct.':/not confirmed/i.test(errText(ex))?'Please confirm your email first — open the link we emailed you.':errText(ex);err.classList.remove('hidden');go.disabled=false}};
}
function newPasswordScreen(){gate(`<div class="box"><h1>Choose a new password</h1><p class="msg err hidden" id="gErr"></p><form id="gForm"><label>New password<input id="gPass" type="password" minlength="8" autocomplete="new-password" required></label><button class="btn pri">Save password</button></form></div>`);
 $('#gForm').onsubmit=async e=>{e.preventDefault();if(weakPw($('#gPass').value)){const x=$('#gErr');x.textContent='The password must have at least 8 characters, including letters and numbers.';x.classList.remove('hidden');return}const {error}=await sb.auth.updateUser({password:$('#gPass').value});if(error){const x=$('#gErr');x.textContent=errText(error);x.classList.remove('hidden');return}recovering=false;start()}}
function onboardScreen(){const nm=(ME.user_metadata&&ME.user_metadata.full_name)||'';
 gate(`<div class="box wide"><h1>Welcome${nm?', '+esc(nm.split(' ')[0]):''}</h1><p class="lede">Your account is ready. Join your school’s ledger book, or register your school if nobody has yet.</p><p class="msg err hidden" id="gErr"></p>
 <div class="two"><section><h2>Join my school</h2><p class="note"><b>For teachers and laboratory staff.</b> If your school already uses Laboratory Ledgers, ask your school admin for the school code (in Settings → Staff). The admin approves you and chooses your role.</p>
 <form id="fJoin"><label>School code<input id="jCode" required autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.1em"></label><label>Your full name<input id="jName" required value="${esc(nm)}"></label><button class="btn pri">Ask to join</button></form></section>
 <section><h2>Register a new school</h2><p class="note"><b>Only for the first person from a school</b>, who becomes its admin. A school can be registered only once; the admin can make other staff admins later.</p>
 <form id="fNew"><label>Name of the institution<input id="nSchool" required placeholder="e.g. Kinzudi Secondary School"></label><label>Your full name<input id="nName" required value="${esc(nm)}"></label><button class="btn">Register school</button></form></section></div>
 <div class="links"><button id="gOut">Sign out (${esc(ME.email)})</button></div></div>`);
 const fail=ex=>{const x=$('#gErr');x.textContent=/SCHOOL_EXISTS/.test(errText(ex))?`“${$('#nSchool').value.trim()}” is already registered. Ask that school’s admin for the school code and use “Join my school” — the admin will approve you and choose your role. If yours is a different school with the same name, add its town, e.g. “Mwembeni Secondary School – Kahama”.`:errText(ex);x.classList.remove('hidden');if(/SCHOOL_EXISTS/.test(errText(ex)))$('#jCode').focus();window.scrollTo(0,0)};
 $('#gOut').onclick=signOut;
 $('#fNew').onsubmit=async e=>{e.preventDefault();e.submitter&&(e.submitter.disabled=true);const {error}=await sb.rpc('create_school',{p_name:$('#nSchool').value,p_full_name:$('#nName').value});if(error){fail(error);e.submitter&&(e.submitter.disabled=false);return}start()};
 $('#fJoin').onsubmit=async e=>{e.preventDefault();const {error}=await sb.rpc('join_school',{p_code:$('#jCode').value,p_full_name:$('#jName').value});if(error){fail(error);return}start()};
}
function pendingScreen(){gate(`<div class="box"><h1>Waiting for approval</h1><p class="lede">Your request to join has been sent. Your school admin approves it in <b>Settings → Staff</b>. Then come back here.</p><div class="links"><button id="gRe">Check again</button><button id="gOut">Sign out</button><button id="gLeave">Cancel my request</button></div></div>`);
 $('#gRe').onclick=start;$('#gOut').onclick=signOut;$('#gLeave').onclick=async()=>{await sb.from('members').delete().eq('user_id',ME.id).eq('active',false);start()}}
/* Innovista Shule: on innovista-shule.vercel.app the app is served at /lab/ and already shares the Hub's sign-in
   (same supabase-js key). Signing out there signs out of every app on the Hub and returns to its home. */
const ONHUB=/^\/lab(\/|$)/.test(location.pathname);
/* Innovista Shule: a way back to the Hub's home. The installed app has no browser Back button, so when this app is
   opened inside Innovista Shule it shows a small "Innovista Shule" button (bottom left) that returns home. */
(function () {
  if (!ONHUB) return;
  var add = function () {
    if (document.getElementById('shule-home')) return;
    var a = document.createElement('a'); a.id = 'shule-home'; a.href = '/';
    a.title = 'Rudi Innovista Shule (Back to Innovista Shule)'; a.setAttribute('aria-label', a.title);
    var i = document.createElement('span'); i.setAttribute('aria-hidden', 'true'); i.textContent = '⌂'; i.style.fontSize = '18px';
    var t = document.createElement('b'); t.textContent = 'Innovista Shule'; if (innerWidth < 600) t.style.display = 'none';
    a.appendChild(i); a.appendChild(t);
    a.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483000;display:flex;align-items:center;gap:6px;min-width:44px;height:44px;padding:0 14px;justify-content:center;border-radius:22px;background:#0e6b55;color:#fff;font:600 14px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25);opacity:.94';
    document.body.appendChild(a);
    /* and a refresh button beside it: the installed app has no browser Reload either */
    var r = document.createElement('button'); r.id = 'shule-refresh'; r.type = 'button'; r.textContent = '⟳';
    r.title = 'Onyesha upya (Refresh)'; r.setAttribute('aria-label', r.title);
    r.style.cssText = 'position:fixed;bottom:12px;z-index:2147483000;width:44px;height:44px;border:0;border-radius:22px;background:#fff;color:#0e6b55;font:700 22px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);opacity:.94';
    r.style.left = (12 + a.offsetWidth + 8) + 'px';
    r.onclick = function () { location.reload(); };
    document.body.appendChild(r);
    /* neither button belongs on paper: hidden when printing or saving as PDF */
    var ps = document.createElement('style'); ps.textContent = '@media print{#shule-home,#shule-refresh{display:none!important}}'; (document.head || document.body).appendChild(ps);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();

async function signOut(){try{channel&&sb.removeChannel(channel)}catch(e){}channel=null;await sb.auth.signOut();ME=MEM=SCHOOL=null;S={set:{...DEF_SET},labs:[],data:{}};if(ONHUB){['subjectTeacherSystem_session_v1','srs-session-v1'].forEach(k=>{try{localStorage.removeItem(k)}catch(e){}});location.href='/';return}signInScreen('in')}

/* ---------- loading ---------- */
const cacheKey = () => 'll.cache.' + (SCHOOL ? SCHOOL.id : '');
const obKey = () => 'll.outbox.' + (SCHOOL ? SCHOOL.id : '');
function cacheLocal(){if(!SCHOOL)return;lset(cacheKey(),JSON.stringify({S,SCHOOL,MEM,MEMBERS,at:Date.now()}));lset('ll.lastSchool',SCHOOL.id)}
function setStatus(t,ok){$('#status').innerHTML=(ok?'<b>●</b> ':'')+esc(t)}
async function start(){atSignIn=false;
 if(recovering){newPasswordScreen();return}
 const {data:{session}} = await sb.auth.getSession();
 if(!session){
  // offline with a cached school: still open read-only from cache
  const last=lget('ll.lastSchool');if(!navigator.onLine&&last&&lget('ll.cache.'+last)){openFromCache(last);return}
  signInScreen('in');return}
 ME = session.user;
 let mems;
 try{const r=await sb.from('members').select('school_id,user_id,role,active,full_name,email,created_at').eq('user_id',ME.id).order('created_at');if(r.error)throw r.error;mems=r.data}
 catch(e){const last=lget('ll.lastSchool');if(last&&lget('ll.cache.'+last)){openFromCache(last);return}gate(`<div class="box"><h1>No connection</h1><p class="lede">Connect to the internet once to open your ledgers. After that they open offline too.</p><div class="links"><button id="gRe">Try again</button></div></div>`);$('#gRe').onclick=start;return}
 const act=mems.filter(m=>m.active);
 if(!act.length){if(mems.length)pendingScreen();else onboardScreen();return}
 const pick=act.find(m=>m.school_id===lget('ll.lastSchool'))||act[act.length-1];MEM=pick;
 await loadSchool(pick.school_id);
}
function openFromCache(sid){try{const c=JSON.parse(lget('ll.cache.'+sid));S=c.S;SCHOOL=c.SCHOOL;MEM=c.MEM;MEMBERS=c.MEMBERS||[];outbox=JSON.parse(lget(obKey())||'[]');
 if(!S.labs.find(l=>l.id===cur))cur=S.labs[0]?.id||'';showApp();render();setStatus('Offline — showing saved copy')}catch(e){signInScreen('in')}}
async function loadSchool(sid){
 gate(`<div class="box"><h1>Laboratory Ledgers</h1><p class="lede">Opening your ledger book…</p></div>`);
 try{
  const [sc,lb,mb]=await Promise.all([sb.from('schools').select('id,name,settings,join_code').eq('id',sid).single(),sb.from('labs').select('id,name,dept,sup,mgr,sort').eq('school_id',sid).order('sort').order('created_at'),sb.from('members').select('user_id,full_name,email,role,active,created_at').eq('school_id',sid).order('created_at')]);
  for(const r of [sc,lb,mb])if(r.error)throw r.error;
  SCHOOL=sc.data;MEMBERS=mb.data;MEM=MEMBERS.find(m=>m.user_id===ME.id)||MEM;
  const data={};for(const l of lb.data)data[l.id]={};
  let from=0;for(;;){const r=await sb.from('entries').select('id,lab_id,ledger,data,seq,updated_by,updated_at').eq('school_id',sid).order('seq').range(from,from+999);if(r.error)throw r.error;
   for(const e of r.data){if(!data[e.lab_id])data[e.lab_id]={};(data[e.lab_id][e.ledger]=data[e.lab_id][e.ledger]||[]).push(toRow(e))}
   if(r.data.length<1000)break;from+=1000}
  S={set:{...DEF_SET,...(SCHOOL.settings||{}),school:SCHOOL.name},labs:lb.data,data};
  outbox=JSON.parse(lget(obKey())||'[]');for(const op of outbox)applyLocal(op); // keep unsynced offline changes visible
  if(!S.labs.find(l=>l.id===cur))cur=S.labs[0]?.id||'';
  cacheLocal();showApp();render();setStatus(outbox.length?'Syncing…':'All changes saved',!outbox.length);subscribe();flush();
 }catch(e){if(lget('ll.cache.'+sid)){openFromCache(sid);return}gate(`<div class="box"><h1>Could not open the ledgers</h1><p class="msg err">${esc(errText(e))}</p><div class="links"><button id="gRe">Try again</button><button id="gOut">Sign out</button></div></div>`);$('#gRe').onclick=start;$('#gOut').onclick=signOut}
}
const toRow = e => ({...(e.data||{}), id:e.id, seq:e.seq, _by:e.updated_by, _at:e.updated_at});
const toData = r => {const d={};for(const [k,v] of Object.entries(r))if(k!=='id'&&k!=='seq'&&k[0]!=='_')d[k]=v;return d};

/* ---------- live updates from other staff ---------- */
function subscribe(){try{channel&&sb.removeChannel(channel)}catch(e){}
 channel=sb.channel('school-'+SCHOOL.id)
  .on('postgres_changes',{event:'*',schema:'public',table:'entries',filter:'school_id=eq.'+SCHOOL.id},p=>{
    if(p.eventType==='DELETE'){const id=p.old&&p.old.id;for(const lb of Object.values(S.data))for(const k of KEYS){const a=lb[k];if(!a)continue;const i=a.findIndex(r=>r.id===id);if(i>=0)a.splice(i,1)}}
    else{const e=p.new;if(outbox.some(o=>o.id===e.id))return;const a=rows(e.ledger,e.lab_id);const i=a.findIndex(r=>r.id===e.id);if(i>=0)a[i]=toRow(e);else a.push(toRow(e))}
    softRender()})
  .on('postgres_changes',{event:'*',schema:'public',table:'labs',filter:'school_id=eq.'+SCHOOL.id},()=>refreshMeta())
  .on('postgres_changes',{event:'UPDATE',schema:'public',table:'schools',filter:'id=eq.'+SCHOOL.id},()=>refreshMeta())
  .on('postgres_changes',{event:'*',schema:'public',table:'members',filter:'school_id=eq.'+SCHOOL.id},()=>refreshMeta())
  .subscribe();}
let rt=null;function softRender(){clearTimeout(rt);rt=setTimeout(()=>{cacheLocal();if(!$('#dlg').open)render()},300)}
async function refreshMeta(){const sid=SCHOOL.id;const [sc,lb,mb]=await Promise.all([sb.from('schools').select('id,name,settings,join_code').eq('id',sid).maybeSingle(),sb.from('labs').select('id,name,dept,sup,mgr,sort').eq('school_id',sid).order('sort').order('created_at'),sb.from('members').select('user_id,full_name,email,role,active,created_at').eq('school_id',sid).order('created_at')]);
 if(!sc.data){start();return}SCHOOL=sc.data;S.set={...DEF_SET,...(SCHOOL.settings||{}),school:SCHOOL.name};if(!lb.error)S.labs=lb.data;if(!mb.error){MEMBERS=mb.data;const me=MEMBERS.find(m=>m.user_id===ME.id);if(!me||!me.active){start();return}MEM=me}
 if(!S.labs.find(l=>l.id===cur))cur=S.labs[0]?.id||'';softRender()}

/* ---------- writing: outbox that survives being offline ---------- */
function applyLocal(op){
 if(op.op==='up'){const a=rows(op.ledger,op.lab);const i=a.findIndex(r=>r.id===op.id);const row={...op.data,id:op.id,seq:op.seq,_by:ME&&ME.id,_at:new Date().toISOString()};if(i>=0)a[i]=row;else a.push(row)}
 if(op.op==='del'){const a=rows(op.ledger,op.lab);const i=a.findIndex(r=>r.id===op.id);if(i>=0)a.splice(i,1)}
 if(op.op==='clear'){S.data[op.lab]=S.data[op.lab]||{};S.data[op.lab][op.ledger]=[]}
 if(op.op==='bulk'){const a=rows(op.ledger,op.lab);for(const it of op.items)if(!a.some(r=>r.id===it.id))a.push({...it.data,id:it.id,seq:it.seq})}
}
function queue(ops){if(!canWrite()){toast('Your account can view and print only.');return false}
 for(const op of ops){applyLocal(op);outbox.push(op)}lset(obKey(),JSON.stringify(outbox));cacheLocal();setStatus('Saving…');flush();return true}
async function flush(){if(syncing||!outbox.length||!SCHOOL)return;syncing=true;
 try{while(outbox.length){const op=outbox[0];let error=null;
   if(op.op==='up'){({error}=await sb.from('entries').upsert({id:op.id,school_id:SCHOOL.id,lab_id:op.lab,ledger:op.ledger,data:op.data,seq:op.seq}))}
   else if(op.op==='del'){({error}=await sb.from('entries').delete().eq('id',op.id))}
   else if(op.op==='bulk'){const batch=op.items.map(it=>({id:it.id,school_id:SCHOOL.id,lab_id:op.lab,ledger:op.ledger,data:it.data,seq:it.seq}));for(let i=0;i<batch.length&&!error;i+=400)({error}=await sb.from('entries').upsert(batch.slice(i,i+400)))}
   else if(op.op==='clear'){({error}=await sb.from('entries').delete().eq('lab_id',op.lab).eq('ledger',op.ledger))}
   if(error){if(isNetErr(error)){setStatus('Offline — '+outbox.length+' change'+(outbox.length>1?'s':'')+' waiting');break}
    toast('A change was refused: '+errText(error));outbox.shift();lset(obKey(),JSON.stringify(outbox));continue}
   outbox.shift();lset(obKey(),JSON.stringify(outbox))}
  if(!outbox.length)setStatus('All changes saved',true)}
 catch(e){setStatus('Offline — '+outbox.length+' change(s) waiting')}
 finally{syncing=false}}
window.addEventListener('online',()=>{flush();if(SCHOOL&&ME)refreshMeta()});
setInterval(()=>{if(outbox.length)flush()},30000);
/* ---------- file output ---------- */
function giveFile(name,blob){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)}
function toast(msg,undo){document.querySelector('.toast')?.remove();const t=document.createElement('div');t.className='toast';t.setAttribute('role','status');const s=document.createElement('span');s.textContent=msg;t.appendChild(s);
 if(undo){const b=document.createElement('button');b.textContent='Undo';b.onclick=()=>{undo();t.remove()};t.appendChild(b)}document.body.appendChild(t);setTimeout(()=>t.remove(),undo?7000:4000)}

/* ---------- calculations ---------- */
function storeCalc(list){const by=new Map();const sorted=[...list].sort((a,b)=>(a.date||'').localeCompare(b.date||'')||(a.seq||0)-(b.seq||0));
 for(const r of sorted){const k=nk(r.article);if(!by.has(k))by.set(k,{article:r.article,folio:'',unit:'',model:'',rows:[],rec:0,iss:0});const g=by.get(k);
  g.folio=g.folio||r.folio||'';g.unit=g.unit||r.unit||'';g.model=g.model||r.model||'';g.rec+=num(r.receipt)||0;g.iss+=num(r.issued)||0;g.rows.push({...r,bal:g.rec-g.iss})}
 return [...by.values()].sort((a,b)=>(a.folio&&b.folio?String(a.folio).localeCompare(String(b.folio),undefined,{numeric:true}):0)||nk(a.article).localeCompare(nk(b.article)))}
const sub=r=>{const a=num(r.qty),b=num(r.cost);return a!=null&&b!=null?a*b:null};
const rej=r=>{const v=num(r.rejected);if(v!=null)return v;const a=num(r.qty),b=num(r.accepted);return a!=null&&b!=null?a-b:null};
function inRange(d){return(!flt.from||(d||'')>=flt.from)&&(!flt.to||(d||'')<=flt.to)}
function filtered(key){const D=L[key];let list=rows(key).filter(r=>inRange(r[D.dk]));
 if(flt.q){const s=nk(flt.q);list=list.filter(r=>D.fields.some(f=>nk(r[f.k]).includes(s)))}
 if(key==='procurement'&&flt.cat)list=list.filter(r=>r.category===flt.cat);
 return list.sort((a,b)=>(a[D.dk]||'').localeCompare(b[D.dk]||'')||(a.seq||0)-(b.seq||0))}

/* ---------- print model (shared by preview, browser print and PDF) ---------- */
function headFields(extra){const lb=lab();return [['Name of the institution',S.set.school],['Name of department',lb.dept],['Name of laboratory',lb.name],...(extra||[])]}
const SIGN=()=>[['Remarks of the laboratory supervisor',''],['Name and signature of laboratory supervisor',lab().sup||''],['Date','']];
function padRows(body,cols){const n=flt.blank|0;for(let i=0;i<n;i++)body.push(Array(cols).fill(''));return body}
function model(key){const D=L[key];const bo=flt.blankOnly;const pages=[];
 if(key==='logbook'){const b=bo?[]:filtered(key).map(r=>[fd(r.date),r.planned,r.completed,qn(num(r.hours)),r.remark]);
  pages.push({fields:headFields(),sections:[{head:['Date','Planned practical activities','Completed practical activities','Duration (hours)','Remark & signature'],w:[22,'*','*',20,32],al:['','','','r',''],body:padRows(b,5)}],sign:SIGN()})}
 if(key==='procurement'){const list=bo?[]:filtered(key);const cats=flt.cat?[flt.cat]:CATS.filter(c=>list.some(r=>r.category===c));if(!cats.length)cats.push(flt.cat||'Chemicals');
  const secs=cats.map((c,ci)=>{let tot=0;const b=list.filter(r=>r.category===c).map((r,i)=>{const s=sub(r);tot+=s||0;return[(i+1)+'.',r.item,qn(num(r.qty)),r.unit,money(num(r.cost)),money(s),r.remark]});
   return{caption:`(${'abcd'[ci]}) ${c}`,head:['Item No.','Description of items [Statement of requirement / specifications]','Quantity','Unit of measure','Estimated unit cost','Estimated sub-total cost','Remark / Date required'],w:[13,'*',17,18,22,25,26],al:['','','r','','r','r',''],body:padRows(b,7),foot:[{c:`Estimated total cost inclusive of taxes (${S.set.currency})`,span:5,al:'r'},{c:money(tot),al:'r'},'']}});
  const ds=list.map(r=>r.date).filter(Boolean).sort();const dr=ds.length?(ds[0]===ds.at(-1)?fd(ds[0]):fd(ds[0])+' to '+fd(ds.at(-1))):'';
  pages.push({fields:[['Name of an institution',S.set.school],['Name of department',lab().dept],['Name of laboratory',lab().name],['Procuring entity code No.',S.set.pecode],['Type of procurement',cats.join(', ')],['The subject of procurement','Laboratory '+cats.join(', ').toLowerCase()],['User department',lab().dept],['Date',dr]],sections:secs,sign:SIGN()})}
 if(key==='inspection'){const b=bo?[]:filtered(key).map((r,i)=>[(i+1)+'.',r.item,r.unit,qn(num(r.qty)),qn(num(r.accepted)),qn(rej(r)),[fd(r.date),r.remarks].filter(Boolean).join(' - ')]);
  pages.push({fields:headFields(),sections:[{intro:'We have clearly, correctly and completely inspected all the goods delivered as per the above-mentioned order. The mentioned goods are on the list of the inspected goods. The accepted and/or rejected items and reasons for rejection have been indicated in the table below.',caption:'List of inspected goods / checklist',head:['SN','Description of item (specifications)','Unit of measure','Quantity','Quantity accepted','Quantity rejected','Remarks'],w:[10,'*',20,18,20,20,40],al:['','','','r','r','r',''],body:padRows(b,7)}],sign:SIGN()})}
 if(key==='store'){let groups=storeCalc(rows('store'));if(flt.art)groups=groups.filter(g=>nk(g.article)===flt.art);
  if(bo||!groups.length)groups=[{article:'',folio:'',unit:'',model:'',rows:[]}];
  for(const g of groups){const vis=g.rows.filter(r=>inRange(r.date));const before=g.rows.filter(r=>flt.from&&(r.date||'')<flt.from);const b=[];
   if(before.length&&!bo)b.push([fd(flt.from),'','Balance brought forward','','',qn(before.at(-1).bal)]);
   if(!bo)for(const r of vis)b.push([fd(r.date),r.voucher,r.party,qn(num(r.receipt)),qn(num(r.issued)),qn(r.bal)]);
   pages.push({fields:[['Name of an institution',S.set.school],['Name of laboratory',lab().name],['Folio No.',g.folio],['Article / designation',g.article],['Unit of issue / receipt',g.unit],['Model / size / type',g.model]],sections:[{head:['Date','Receipt / issue voucher','From whom received / issued','Receipt','Issued','Balance'],w:[22,30,'*',20,20,22],al:['','','','r','r','r'],body:padRows(b,6)}],sign:SIGN()})}}
 if(key==='loan'){const b=bo?[]:filtered(key).map((r,i)=>[(i+1)+'.',r.item,qn(num(r.qty)),fd(r.dateOut),r.borrower,r.manager||lab().mgr||'',fd(r.dateBack),'',r.comments]);
  pages.push({fields:headFields(),sections:[{head:['S/N','Description of item and specifications','Qty','Date of borrowing / issuing','Name and signature of the borrower / recipient','Name and signature of the laboratory manager','Date of returning','Signature of the borrower / recipient','Comments and signature of laboratory manager'],w:[10,'*',11,22,38,34,20,26,40],al:['','','r','','','','','',''],body:padRows(b,9)}],sign:[]})}
 if(key==='broken'){const b=bo?[]:filtered(key).map((r,i)=>[(i+1)+'.',r.item,qn(num(r.qty)),r.kind==='Damaged'?'Yes':'',r.kind==='Broken'?'Yes':'',fd(r.date),r.person,r.comments]);
  pages.push({fields:headFields(),sections:[{head:['S/N','Description of item (specifications)','Qty','Damaged','Broken','Date of event','Name and signature of the person involved in damage or breakage','Comments by the laboratory manager'],w:[10,'*',12,18,16,22,52,50],al:['','','r','','','','',''],body:padRows(b,8)}],sign:[]})}
 if(key==='stock'){const asAt=flt.to||today();const g=storeCalc(rows('store').filter(r=>!r.date||r.date<=asAt));
  const b=bo?[]:g.map((x,i)=>[(i+1)+'.',[x.article,x.model,x.unit&&('('+x.unit+')')].filter(Boolean).join(' '),qn(x.rec),qn(x.iss),qn(x.rec-x.iss),'']);
  pages.push({fields:[...headFields(),['Date of stock-taking',bo?'':fd(asAt)]],sections:[{head:['SN','Description of the items & specifications','Receipts (Qty)','Issued (Qty)','Balance (Qty)','Signature of laboratory manager'],w:[10,'*',24,22,24,36],al:['','','r','r','r',''],body:padRows(b,6)}],sign:SIGN().slice(1)})}
 return{title:D.title,land:!!D.land,pages}}

/* ---------- PDF ---------- */
async function pdf(key){if(!window.jspdf||!window.jspdf.jsPDF){toast('The PDF tool is still loading. Try again in a moment.');return}
 const m=model(key);const {jsPDF}=window.jspdf;const doc=new jsPDF({orientation:m.land?'landscape':'portrait',unit:'mm',format:'a4'});
 const W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight(),M=14;
 const dotted=(x,y)=>{doc.setLineDashPattern([.4,.8],0);doc.line(x,y+1,W-M,y+1);doc.setLineDashPattern([],0)};
 m.pages.forEach((pg,pi)=>{if(pi)doc.addPage();let y=16;doc.setFont('helvetica','bold');doc.setFontSize(11);
  doc.text(S.set.hdr1||'',W/2,y,{align:'center'});y+=5;if(S.set.hdr2){doc.text(S.set.hdr2,W/2,y,{align:'center'});y+=5}
  doc.setFontSize(12);y+=3;doc.text(m.title,W/2,y,{align:'center'});const tw=doc.getTextWidth(m.title);doc.setLineWidth(.3);doc.line(W/2-tw/2,y+1,W/2+tw/2,y+1);y+=8;
  doc.setFontSize(10);for(const[k,v]of pg.fields){doc.setFont('helvetica','normal');const lb=k+': ';doc.text(lb,M,y);const x=M+doc.getTextWidth(lb);doc.setFont('helvetica','bold');doc.text(String(v||''),x+1,y-.4);dotted(x,y);y+=6.2}
  y+=2;
  for(const s of pg.sections){doc.setFont('helvetica','normal');doc.setFontSize(9.5);
   if(s.intro){const ls=doc.splitTextToSize(s.intro,W-2*M);doc.text(ls,M,y);y+=ls.length*4.4+2}
   if(s.caption){doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text(s.caption,M,y+2);y+=5}
   const fixed=s.w.filter(x=>x!=='*').reduce((a,b)=>a+b,0),stars=s.w.filter(x=>x==='*').length;const cs={};
   s.w.forEach((w,i)=>{cs[i]={cellWidth:w==='*'?Math.max(30,(W-2*M-fixed)/stars):w,halign:s.al[i]==='r'?'right':'left'}});
   const cell=c=>typeof c==='object'&&c?{content:c.c??'',colSpan:c.span||1,styles:{halign:c.al==='r'?'right':'left'}}:{content:c==null?'':String(c)};
   doc.autoTable({startY:y,head:[s.head],body:s.body.map(r=>r.map(cell)),foot:s.foot?[s.foot.map(cell)]:undefined,showFoot:'lastPage',theme:'grid',margin:{left:M,right:M,top:16},
    styles:{font:'helvetica',fontSize:8.6,cellPadding:1.5,lineColor:[0,0,0],lineWidth:.2,textColor:[0,0,0],minCellHeight:6.5,valign:'top',overflow:'linebreak'},
    headStyles:{fillColor:[232,232,232],textColor:[0,0,0],fontStyle:'bold',fontSize:8.2},footStyles:{fillColor:[244,244,244],textColor:[0,0,0],fontStyle:'bold'},columnStyles:cs});
   y=doc.lastAutoTable.finalY+7}
  if(pg.sign.length){if(y>H-34){doc.addPage();y=20}doc.setFontSize(10);for(const[k,v]of pg.sign){doc.setFont('helvetica','normal');const lb=k+': ';doc.text(lb,M,y);const x=M+doc.getTextWidth(lb);if(v){doc.setFont('helvetica','bold');doc.text(v,x+1,y-.4)}dotted(x,y);y+=8}}
 });
 const n=doc.getNumberOfPages();for(let i=1;i<=n;i++){doc.setPage(i);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(90);doc.text(`${S.set.school} - ${lab().name} - ${L[key].name} ledger`,M,H-7);doc.text(`Page ${i} of ${n}`,W-M,H-7,{align:'right'});doc.setTextColor(0)}
 giveFile(`${L[key].code} ${L[key].name.replace(/[^A-Za-z ]/g,'').trim()} - ${lab().name} - ${today()}.pdf`,doc.output('blob'))}
function printNow(key){$('#pageSize').textContent=`@media print{@page{size:A4 ${L[key].land?'landscape':'portrait'};margin:0}}`;window.print()}

/* ---------- views ---------- */
function render(){if(!SCHOOL)return;
 $('#schoolName').textContent=S.set.school+(lab().name?' · '+lab().name:'');
 $('#labSel').innerHTML=S.labs.map(l=>`<option value="${esc(l.id)}"${l.id===cur?' selected':''}>${esc(l.name)}</option>`).join('');
 const pend=MEMBERS.filter(m=>!m.active).length;
 $('#bSettings').innerHTML='Settings'+(isAdmin()&&pend?` <span class="badge pend">${pend}</span>`:'');
 $('#bImport').classList.toggle('hidden',!canWrite());
 $('#bMe').textContent=(MEM&&MEM.full_name)||(ME&&ME.email)||'Account';
 $('#nav').innerHTML=`<button data-v="home" class="${view==='home'?'on':''}"><b>·</b>Overview</button>`+Object.entries(L).map(([k,d])=>`<button data-v="${k}" class="${view===k?'on':''}"><b>${d.code}</b>${esc(d.name)}</button>`).join('');
 if(!S.labs.length){$('#main').innerHTML=`<h1>No laboratories yet</h1><p class="lede">${isAdmin()?'Add a laboratory in Settings.':'Ask your school admin to add a laboratory.'}</p>`;bindMain();return}
 $('#main').innerHTML=view==='home'?home():ledgerView(view);bindMain();if(view==='home')loadActivity()}
function home(){const st=storeCalc(rows('store'));const zero=st.filter(g=>g.rec-g.iss<=0);const out=rows('loan').filter(r=>!r.dateBack);
 const yr=String(new Date().getFullYear());const proc=rows('procurement').filter(r=>(r.date||'').startsWith(yr)).reduce((a,r)=>a+(sub(r)||0),0);
 const brk=rows('broken').filter(r=>(r.date||'').startsWith(yr));const hrs=rows('logbook').filter(r=>(r.date||'').startsWith(yr)).reduce((a,r)=>a+(num(r.hours)||0),0);
 const total=KEYS.reduce((a,k)=>a+rows(k).length,0);
 return `<h1>${esc(lab().name)}</h1><p class="lede">${esc(S.set.school)} · ${esc(lab().dept)} department. Every ledger is kept for this laboratory; switch laboratory at the top.</p>
 ${total||!canWrite()?'':`<ol class="steps"><li>Open <b>Settings</b> and check the school details, laboratories and supervisor names.</li><li>Download the <b>Template</b> and fill in the Excel sheets you need, one row per entry.</li><li>Click <b>Upload data</b> to bring the rows into this laboratory’s ledgers.</li><li>Open a ledger, choose <b>Print layout</b>, then <b>Print</b> or download the PDF.</li></ol>`}
 <div class="kpis">
 <div class="card kpi"><div class="n">${st.length}</div><div class="t">Articles in store</div></div>
 <div class="card kpi ${zero.length?'alert':''}"><div class="n">${zero.length}</div><div class="t">Articles out of stock</div></div>
 <div class="card kpi ${out.length?'alert':''}"><div class="n">${out.length}</div><div class="t">Items on loan, not returned</div></div>
 <div class="card kpi"><div class="n">${money(proc)}</div><div class="t">${esc(S.set.currency)} requested in ${yr}</div></div>
 <div class="card kpi"><div class="n">${brk.length}</div><div class="t">Breakages in ${yr}</div></div>
 <div class="card kpi"><div class="n">${qn(hrs)}</div><div class="t">Practical hours logged in ${yr}</div></div></div>
 <div class="cols2">
 <div class="card"><h3>Items on loan</h3>${out.length?`<div class="scroll"><table class="grid stack"><thead><tr><th>Item</th><th>Borrower</th><th>Since</th></tr></thead><tbody>${out.slice(0,12).map(r=>`<tr><td>${esc(r.item)}</td><td>${esc(r.borrower)}</td><td class="nowrap">${esc(fd(r.dateOut))}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Everything has been returned.</p>'}</div>
 <div class="card"><h3>Out of stock</h3>${zero.length?`<div class="scroll"><table class="grid stack"><thead><tr><th>Article</th><th>Folio</th><th class="r">Balance</th></tr></thead><tbody>${zero.slice(0,12).map(g=>`<tr><td>${esc(g.article)}</td><td>${esc(g.folio)}</td><td class="r">${qn(g.rec-g.iss)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">No article has run out.</p>'}</div>
 <div class="card"><h3>Recent activity in the school</h3><ul class="hist" id="activity" style="padding:0 16px 10px"><li class="note">Loading…</li></ul></div>
 <div class="card"><h3>Ledger entries</h3><table class="grid"><tbody>${KEYS.map(k=>`<tr><td><b>${L[k].code}</b> ${esc(L[k].name)}</td><td class="r">${rows(k).length}</td></tr>`).join('')}</tbody></table></div>
 </div>`}
async function loadActivity(){const ul=$('#activity');if(!ul)return;
 const {data,error}=await sb.from('entry_history').select('entry_id,lab_id,ledger,action,data,changed_by,changed_at').eq('school_id',SCHOOL.id).order('changed_at',{ascending:false}).limit(12);
 if(!$('#activity'))return;if(error){ul.innerHTML='<li class="note">Activity shows when you are online.</li>';return}
 if(!data.length){ul.innerHTML='<li class="note">Nothing yet.</li>';return}
 ul.innerHTML=data.map(h=>{const D=L[h.ledger]||{name:h.ledger};const lb=S.labs.find(l=>l.id===h.lab_id);const what=(h.data&&(h.data[D.main]||h.data.item||h.data.article))||'';
  return `<li><b>${esc(memberName(h.changed_by)||'Someone')}</b> ${esc(h.action)} ${esc(what?'“'+String(what).slice(0,60)+'”':'an entry')} <small>in ${esc(D.name)}${lb?' · '+esc(lb.name):''} · ${esc(fdt(h.changed_at))}</small></li>`}).join('')}
function colsFor(key){const D=L[key];const c=D.fields.filter(f=>!['folio','unit','model'].includes(f.k)||key!=='store').map(f=>({h:f.l,v:r=>f.t==='date'?fd(r[f.k]):f.t==='num'?(f.k==='cost'?money(num(r[f.k])):qn(num(r[f.k]))):r[f.k],r:f.t==='num',nw:f.t==='date'}));
 if(key==='procurement')c.splice(6,0,{h:'Sub-total',v:r=>money(sub(r)),r:1});
 if(key==='inspection')c[5].v=r=>qn(rej(r));
 if(key==='store')c.splice(6,0,{h:'Balance',v:r=>qn(r._bal),r:1});
 if(key==='loan')c.push({h:'Status',v:r=>r.dateBack?'<span class="pill in">Returned</span>':'<span class="pill out">On loan</span>',html:1});
 return c}
function ledgerView(key){const D=L[key];const arts=storeCalc(rows('store'));
 let ctl=`<label>Search<input type="search" id="fq" value="${esc(flt.q)}" placeholder="Item, name…"></label><label>From<input type="date" id="ff" value="${esc(flt.from)}"></label><label>${key==='stock'?'Stock-taking date':'To'}<input type="date" id="ft" value="${esc(flt.to)}"></label>`;
 if(key==='procurement')ctl+=`<label>Category<select id="fc"><option value="">All</option>${CATS.map(c=>`<option${flt.cat===c?' selected':''}>${c}</option>`).join('')}</select></label>`;
 if(key==='store')ctl+=`<label>Article<select id="fa"><option value="">All articles</option>${arts.map(g=>`<option value="${esc(nk(g.article))}"${flt.art===nk(g.article)?' selected':''}>${esc(g.article)}</option>`).join('')}</select></label>`;
 if(key==='stock'){ctl=`<label>Stock-taking date<input type="date" id="ft" value="${esc(flt.to)}"></label>`;mode='print'}
 const pr=`<label>Empty rows<input type="number" id="fb" min="0" max="60" value="${flt.blank}" style="width:90px"></label><label style="display:flex;gap:6px;align-items:center;min-height:44px"><input type="checkbox" id="fbo"${flt.blankOnly?' checked':''} style="min-height:auto;width:20px;height:20px"> Blank form</label><button class="btn red" id="bPrint">Print</button><button class="btn" id="bPdf">Download PDF</button>`;
 const head=`<h1>${esc(D.title.replace(/^[A-G][:.]\s*/,''))}</h1><p class="lede">${esc(D.lede)}</p>
 ${D.calc?'':`<div class="tabs" role="tablist"><button data-m="entries" class="${mode==='entries'?'on':''}">Entries (${rows(key).length})</button><button data-m="print" class="${mode==='print'?'on':''}">Print layout</button></div>`}
 <div class="bar">${ctl}${!D.calc&&mode==='entries'&&canWrite()?'<button class="btn pri" id="bAdd">Add entry</button>':''}${mode==='print'?pr:''}</div>`;
 if(mode==='print'||D.calc)return head+preview(key);
 const list=filtered(key);if(key==='store'){const bal=new Map();for(const g of arts)for(const r of g.rows)bal.set(r.id,r.bal);list.forEach(r=>r._bal=bal.get(r.id))}
 const cols=colsFor(key);
 return head+`<div class="card scroll">${list.length?`<table class="grid stack"><thead><tr>${cols.map(c=>`<th class="${c.r?'r':''}">${esc(c.h)}</th>`).join('')}<th></th></tr></thead><tbody>${list.map(r=>`<tr>${cols.map(c=>`<td class="${c.r?'r':''}${c.nw?' nowrap':''}">${c.html?c.v(r):esc(c.v(r))}</td>`).join('')}<td class="acts"><button data-e="${esc(r.id)}">${canWrite()?'Edit':'View'}</button>${canWrite()?`<button data-d="${esc(r.id)}">Delete</button>`:''}</td></tr>`).join('')}</tbody>${key==='procurement'?`<tfoot><tr><td colspan="6" class="r"><b>Total (${esc(S.set.currency)})</b></td><td class="r"><b>${money(list.reduce((a,r)=>a+(sub(r)||0),0))}</b></td><td colspan="2"></td></tr></tfoot>`:''}</table>`:`<p class="empty">${rows(key).length?'No entries match these filters.':canWrite()?'No entries yet. Add one, or upload the filled template.':'No entries yet.'}</p>`}</div>`}
function preview(key){const m=model(key);return `<div class="desk">${m.pages.map(pg=>`<div class="paper${m.land?' land':''}"><div class="h1">${esc(S.set.hdr1)}</div><div class="h1">${esc(S.set.hdr2)}</div><div class="h2">${esc(m.title)}</div>
 ${pg.fields.map(([k,v])=>`<div class="fl">${esc(k)}: <span><b>${esc(v)}</b></span></div>`).join('')}
 ${pg.sections.map(s=>`${s.intro?`<p class="intro">${esc(s.intro)}</p>`:''}${s.caption?`<div class="cap">${esc(s.caption)}</div>`:''}<table><thead><tr>${s.head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.body.length?s.body.map(r=>`<tr>${r.map((c,i)=>`<td class="${s.al[i]==='r'?'r':''}${r.every(x=>x==='')?' blank':''}">${esc(c)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${s.head.length}" style="text-align:center;color:#777">No entries in this period</td></tr>`}</tbody>${s.foot?`<tfoot><tr>${s.foot.map(c=>typeof c==='object'?`<td colspan="${c.span||1}" class="${c.al==='r'?'r':''}">${esc(c.c)}</td>`:`<td>${esc(c)}</td>`).join('')}</tr></tfoot>`:''}</table>`).join('')}
 ${pg.sign.length?`<div class="sign">${pg.sign.map(([k,v])=>`<div>${esc(k)}: <span><b>${esc(v)}</b></span></div>`).join('')}</div>`:''}</div>`).join('')}</div>`}

function bindMain(){
 document.querySelectorAll('#nav button').forEach(b=>b.onclick=()=>{view=b.dataset.v;lset('ll.view',view);mode='entries';flt.art='';render();window.scrollTo(0,0)});
 document.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{mode=b.dataset.m;render()});
 const on=(id,ev,fn)=>{const e=$(id);if(e)e[ev]=fn};
 on('#fq','oninput',e=>{flt.q=e.target.value;clearTimeout(window._qt);window._qt=setTimeout(()=>{render();const i=$('#fq');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}},250)});
 on('#ff','onchange',e=>{flt.from=e.target.value;render()});on('#ft','onchange',e=>{flt.to=e.target.value;render()});
 on('#fc','onchange',e=>{flt.cat=e.target.value;render()});on('#fa','onchange',e=>{flt.art=e.target.value;render()});
 on('#fb','onchange',e=>{flt.blank=Math.max(0,Math.min(60,e.target.value|0));render()});on('#fbo','onchange',e=>{flt.blankOnly=e.target.checked;if(flt.blankOnly&&!flt.blank)flt.blank=20;render()});
 on('#bPdf','onclick',()=>pdf(view));on('#bPrint','onclick',()=>printNow(view));on('#bAdd','onclick',()=>form(view));
 document.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>form(view,rows(view).find(r=>r.id===b.dataset.e)));
 document.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{const gone=rows(view).find(r=>r.id===b.dataset.d);if(!gone)return;const k=view,lb=cur;
  if(queue([{op:'del',lab:lb,ledger:k,id:gone.id}])){render();toast('Entry deleted.',()=>{queue([{op:'up',lab:lb,ledger:k,id:gone.id,seq:gone.seq,data:toData(gone)}]);render()})}});
}

/* ---------- entry form ---------- */
function suggest(key,f){const set=new Set();for(const lb of S.labs)for(const k of KEYS)for(const r of rows(k,lb.id)){if(r[f.k]&&(k===key||f.k==='unit'))set.add(r[f.k])}
 if(f.k==='manager')for(const l of S.labs)if(l.mgr)set.add(l.mgr);return [...set].slice(0,300)}
function form(key,rec){const D=L[key];const ro=!canWrite();const r=rec?{...rec}:{[D.dk]:today()};if(key==='loan'&&!rec)r.manager=lab().mgr||'';
 const dlg=$('#dlg');dlg.innerHTML=`<form method="dialog" id="ef"><div class="mh"><h2>${ro?'View':rec?'Edit':'New'} ${esc(D.name.toLowerCase())} entry</h2><button class="btn ghost sm" value="cancel" formnovalidate aria-label="Close">✕</button></div>
 <div class="mb"><fieldset style="border:0;padding:0;margin:0" ${ro?'disabled':''}><div class="f">${D.fields.map(f=>{const id='f_'+f.k;const v=esc(r[f.k]??'');const lb=`${esc(f.l)}${f.req?' *':''}`;
  if(f.t==='area')return `<label class="${f.full?'full':''}">${lb}<textarea id="${id}" ${f.req?'required':''}>${v}</textarea></label>`;
  if(f.t==='sel')return `<label>${lb}<select id="${id}" ${f.req?'required':''}>${f.o.map(o=>`<option${r[f.k]===o?' selected':''}>${o}</option>`).join('')}</select></label>`;
  if(f.t==='list')return `<label class="${f.full?'full':''}">${lb}<input id="${id}" list="dl_${f.k}" value="${v}" ${f.req?'required':''} autocomplete="off"><datalist id="dl_${f.k}">${suggest(key,f).map(s=>`<option value="${esc(s)}">`).join('')}</datalist></label>`;
  return `<label class="${f.full?'full':''}">${lb}<input id="${id}" type="${f.t==='date'?'date':f.t==='num'?'number':'text'}" ${f.t==='num'?'step="any" min="0" inputmode="decimal"':''} value="${v}" ${f.req?'required':''}></label>`}).join('')}</div></fieldset>
 ${key==='store'&&!ro?'<p class="note">Pick an existing article and its folio, unit and model fill in by themselves. Enter either a quantity received or a quantity issued.</p>':''}
 ${key==='inspection'&&!ro?'<p class="note">Leave “Quantity rejected” empty and it is worked out as delivered minus accepted.</p>':''}
 ${rec?`<p class="note">Last changed${rec._by?' by '+esc(memberName(rec._by)||'a former member'):''}${rec._at?' on '+esc(fdt(rec._at)):''}. <button type="button" class="btn ghost sm" id="bHist" style="text-decoration:underline;padding:0">Show full history</button></p><ul class="hist" id="histList"></ul>`:''}
 <p class="note warn" id="ferr"></p></div>
 <div class="mf">${ro?'<button class="btn" value="cancel" formnovalidate>Close</button>':`${rec?'':'<button class="btn" value="again">Save and add another</button>'}<button class="btn pri" value="ok">Save entry</button>`}</div></form>`;
 dlg.showModal();
 const hb=$('#bHist');if(hb)hb.onclick=async()=>{hb.disabled=true;const {data,error}=await sb.from('entry_history').select('action,data,changed_by,changed_at').eq('entry_id',rec.id).order('changed_at',{ascending:false}).limit(50);
  $('#histList').innerHTML=error?'<li class="note">History shows when you are online.</li>':data.map(h=>`<li><b>${esc(h.action)}</b> by ${esc(memberName(h.changed_by)||'someone')} <small>${esc(fdt(h.changed_at))}</small><br><small>${esc(D.fields.map(f=>h.data&&h.data[f.k]!==''&&h.data[f.k]!=null?f.l+': '+(f.t==='date'?fd(h.data[f.k]):h.data[f.k]):'').filter(Boolean).join(' · '))}</small></li>`).join('')};
 if(key==='store'&&!ro){const a=$('#f_article');a.onchange=()=>{const g=storeCalc(rows('store')).find(x=>nk(x.article)===nk(a.value));if(g){for(const k of['folio','unit','model']){const el=$('#f_'+k);if(!el.value)el.value=g[k]||''}}}}
 $('#ef').onsubmit=e=>{const act=e.submitter&&e.submitter.value;if(act==='cancel'||ro)return;
  const out=rec?toData(rec):{};for(const f of D.fields){const el=$('#f_'+f.k);out[f.k]=f.t==='num'?(el.value===''?'':Number(el.value)):el.value.trim()}
  if(key==='store'&&out.receipt===''&&out.issued===''){e.preventDefault();$('#ferr').textContent='Enter a quantity received or a quantity issued.';return}
  if(key==='loan'&&out.dateBack&&out.dateBack<out.dateOut){e.preventDefault();$('#ferr').textContent='The return date is before the borrowing date.';return}
  if(key==='store'&&num(out.issued)){const g=storeCalc(rows('store').filter(x=>!rec||x.id!==rec.id)).find(x=>nk(x.article)===nk(out.article));const bal=g?g.rec-g.iss:0;
   if(num(out.issued)-(num(out.receipt)||0)>bal&&!e.submitter.dataset.sure){e.preventDefault();e.submitter.dataset.sure=1;e.submitter.textContent='Save anyway';$('#ferr').textContent=`Only ${qn(bal)} in store for this article. Issuing ${qn(num(out.issued))} makes the balance negative.`;return}}
  queue([{op:'up',lab:cur,ledger:key,id:rec?rec.id:uuid(),seq:rec?rec.seq:Date.now(),data:out}]);render();if(act==='again')setTimeout(()=>form(key),50)}}

/* ---------- settings (school, laboratories, staff, backup) ---------- */
async function settings(tab,fresh){tab=tab||(isAdmin()?'school':'me');if(tab==='staff'&&!fresh&&navigator.onLine){try{await refreshMeta()}catch(e){}return settings('staff',true)}const dlg=$('#dlg');const s=S.set;const adm=isAdmin();
 const tabs=[['school','School'],['labs','Laboratories'],['staff','Staff'],['me','My account'],['backup','Backup']].filter(([k])=>adm||k==='me'||k==='backup');
 let body='';
 if(tab==='school')body=`<div class="f"><label class="full">Heading line 1<input id="s_hdr1" value="${esc(s.hdr1)}"></label><label class="full">Heading line 2<input id="s_hdr2" value="${esc(s.hdr2)}"></label>
  <label class="full">Name of the institution<input id="s_school" value="${esc(s.school)}" required></label><label>Procuring entity code No.<input id="s_pecode" value="${esc(s.pecode)}"></label><label>Currency<input id="s_currency" value="${esc(s.currency)}"></label></div>`;
 if(tab==='labs')body=`<p class="note" style="margin-top:0">Each laboratory keeps its own ledgers. Supervisor and manager names are printed on the forms.</p>
  <div class="labrow note" style="margin-bottom:2px"><span>Laboratory</span><span>Department</span><span>Supervisor</span><span>Lab manager</span><span></span></div><div id="labs"></div><button type="button" class="btn sm" id="addLab">Add laboratory</button>`;
 if(tab==='staff'){const others=MEMBERS;body=`<p style="margin-top:0">Staff join with this school code, then you approve them here.</p><p><span class="code" id="jc">${esc(SCHOOL.join_code||'')}</span> <button type="button" class="btn sm" id="cpCode">Copy</button> <button type="button" class="btn sm ghost" id="newCode">Make a new code</button></p>
  <p class="note">Roles: <b>Admin</b> manages settings, laboratories and staff · <b>Staff</b> adds and edits entries · <b>Viewer</b> can only view and print.</p>
  <div id="staffList">${others.map(m=>`<div class="staffrow"><div><b>${esc(m.full_name||'(no name)')}</b>${m.user_id===ME.id?' <span class="badge">you</span>':''}${m.active?'':' <span class="badge pend">waiting</span>'}<br><small class="note">${esc(m.email)}</small></div>
   <select data-role="${esc(m.user_id)}" aria-label="Role">${['admin','staff','viewer'].map(r=>`<option value="${r}"${m.role===r?' selected':''}>${r[0].toUpperCase()+r.slice(1)}</option>`).join('')}</select>
   <div style="display:flex;gap:6px;flex-wrap:wrap">${m.active?'':`<button type="button" class="btn sm pri" data-ok="${esc(m.user_id)}">Approve</button>`}${m.user_id===ME.id?'':`<button type="button" class="btn sm" data-off="${esc(m.user_id)}">${m.active?'Remove':'Decline'}</button>`}</div></div>`).join('')}</div>`}
 if(tab==='me')body=`<div class="f"><label class="full">Your full name<input id="m_name" value="${esc(MEM.full_name||'')}"></label><label class="full">Email<input value="${esc(ME.email)}" disabled></label><label class="full">New password (leave empty to keep)<input id="m_pass" type="password" minlength="8" autocomplete="new-password"></label></div>
  <p class="note">You are <b>${esc(MEM.role)}</b> at ${esc(S.set.school)}.</p><button type="button" class="btn" id="mOut">Sign out</button>`;
 if(tab==='backup')body=`<p style="margin-top:0">Download every laboratory’s ledgers as one file to keep safe.${adm?' An admin can also restore from a backup file — this replaces the current ledgers.':''}</p><button type="button" class="btn" id="sBk">Download backup</button> ${adm?'<button type="button" class="btn ghost" id="sRs">Restore from backup</button>':''}`;
 const saves=['school','labs','me'].includes(tab);
 dlg.innerHTML=`<form method="dialog" id="sf"><div class="mh"><h2>Settings</h2><button class="btn ghost sm" value="cancel" formnovalidate aria-label="Close">✕</button></div>
 <div class="tabs" style="margin:0 20px;overflow-x:auto">${tabs.map(([k,n])=>`<button type="button" data-st="${k}" class="${k===tab?'on':''}">${n}${k==='staff'&&MEMBERS.some(m=>!m.active)?' <span class="badge pend">'+MEMBERS.filter(m=>!m.active).length+'</span>':''}</button>`).join('')}</div>
 <div class="mb">${body}<p class="note warn" id="serr"></p></div>${saves?`<div class="mf"><button class="btn pri" value="ok">Save</button></div>`:''}</form>`;
 if(!dlg.open)dlg.showModal();
 dlg.querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>settings(b.dataset.st));
 const fail=e=>{$('#serr').textContent=isNetErr(e)?'You need to be online to change settings.':/SCHOOL_EXISTS/.test(errText(e))?'Another registered school already uses that name.':errText(e)};
 let draft=null;
 if(tab==='labs'){draft=S.labs.map(l=>({...l}));const paint=()=>{$('#labs').innerHTML=draft.map((l,i)=>`<div class="labrow"><input data-i="${i}" data-k="name" value="${esc(l.name)}" placeholder="Laboratory name" aria-label="Laboratory name"><input data-i="${i}" data-k="dept" value="${esc(l.dept)}" placeholder="Department" aria-label="Department"><input data-i="${i}" data-k="sup" value="${esc(l.sup)}" placeholder="Supervisor" aria-label="Supervisor"><input data-i="${i}" data-k="mgr" value="${esc(l.mgr)}" placeholder="Lab manager" aria-label="Lab manager"><button type="button" class="btn sm" data-rm="${i}" ${draft.length<2?'disabled':''}>Remove</button></div>`).join('');
   dlg.querySelectorAll('[data-i]').forEach(i=>i.oninput=()=>draft[i.dataset.i][i.dataset.k]=i.value);
   dlg.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{const i=+b.dataset.rm;const l=draft[i];const n=l.id?KEYS.reduce((a,k)=>a+rows(k,l.id).length,0):0;if(n&&!b.dataset.sure){b.dataset.sure=1;b.textContent=`Delete with ${n} entries?`;return}draft.splice(i,1);paint()})};
  paint();$('#addLab').onclick=()=>{draft.push({id:null,name:'New laboratory',dept:'',sup:'',mgr:''});paint()}}
 if(tab==='staff'){
  $('#cpCode').onclick=()=>{navigator.clipboard&&navigator.clipboard.writeText(SCHOOL.join_code).then(()=>toast('School code copied.'),()=>toast('Copy the code by hand: '+SCHOOL.join_code))};
  $('#newCode').onclick=async e=>{if(!e.target.dataset.sure){e.target.dataset.sure=1;e.target.textContent='Old code stops working — continue?';return}const {data,error}=await sb.rpc('new_join_code',{sid:SCHOOL.id});if(error)return fail(error);SCHOOL.join_code=data;settings('staff',true)};
  const upd=async(uid,patch)=>{const {error}=await sb.from('members').update(patch).eq('school_id',SCHOOL.id).eq('user_id',uid);if(error)return fail(error);await refreshMeta();settings('staff',true)};
  dlg.querySelectorAll('[data-role]').forEach(s=>s.onchange=()=>upd(s.dataset.role,{role:s.value}));
  dlg.querySelectorAll('[data-ok]').forEach(b=>b.onclick=()=>upd(b.dataset.ok,{active:true}));
  dlg.querySelectorAll('[data-off]').forEach(b=>b.onclick=async()=>{if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Confirm';return}const {error}=await sb.from('members').delete().eq('school_id',SCHOOL.id).eq('user_id',b.dataset.off);if(error)return fail(error);await refreshMeta();settings('staff',true)})}
 if(tab==='me')$('#mOut').onclick=()=>{dlg.close();signOut()};
 if(tab==='backup'){$('#sBk').onclick=backup;const rs=$('#sRs');if(rs)rs.onclick=()=>$('#jsonIn').click()}
 $('#sf').onsubmit=async e=>{if(!e.submitter||e.submitter.value!=='ok')return;e.preventDefault();e.submitter.disabled=true;
  try{
   if(tab==='school'){const st={};for(const k of ['hdr1','hdr2','pecode','currency'])st[k]=$('#s_'+k).value.trim();const name=$('#s_school').value.trim()||S.set.school;
    const {error}=await sb.from('schools').update({name,settings:st}).eq('id',SCHOOL.id);if(error)throw error;S.set={...S.set,...st,school:name};SCHOOL.name=name}
   if(tab==='labs'){const keep=draft.filter(l=>l.name.trim());if(!keep.length)throw new Error('Keep at least one laboratory.');
    const gone=S.labs.filter(l=>!keep.find(d=>d.id===l.id));
    for(const g of gone){const {error}=await sb.from('labs').delete().eq('id',g.id);if(error)throw error;delete S.data[g.id]}
    for(const [i,l] of keep.entries()){const row={school_id:SCHOOL.id,name:l.name.trim(),dept:(l.dept||'').trim(),sup:(l.sup||'').trim(),mgr:(l.mgr||'').trim(),sort:i+1};
     if(l.id){const {error}=await sb.from('labs').update(row).eq('id',l.id);if(error)throw error}else{const {data,error}=await sb.from('labs').insert(row).select('id').single();if(error)throw error;l.id=data.id}}
    await refreshMeta()}
   if(tab==='me'){const nm=$('#m_name').value.trim();const {error}=await sb.rpc('set_my_name',{sid:SCHOOL.id,p_full_name:nm});if(error)throw error;MEM.full_name=nm;
    const pw=$('#m_pass').value;if(pw){if(weakPw(pw))throw new Error('The password must have at least 8 characters, including letters and numbers.');const r=await sb.auth.updateUser({password:pw});if(r.error)throw r.error;toast('Password changed.')}await refreshMeta()}
   cacheLocal();dlg.close();render();toast('Saved.')}
  catch(ex){fail(ex);e.submitter.disabled=false}}}

/* ---------- import from the Excel template ---------- */
function parseDate(v){if(v==null||v==='')return '';if(typeof v==='number'&&v>20000&&v<80000){const d=new Date(Date.UTC(1899,11,30)+Math.round(v)*864e5);return d.getUTCFullYear()+'-'+pad2(d.getUTCMonth()+1)+'-'+pad2(d.getUTCDate())}
 let s=String(v).trim();let m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);if(m)return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
 m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);if(m){const y=m[3].length===2?'20'+m[3]:m[3];return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`}
 s=s.replace(/(\d+)(st|nd|rd|th)/i,'$1').replace(/,/g,' ');const t=Date.parse(s);if(!isNaN(t))return isoOf(new Date(t));return null}
function readBook(wb){const found={};const warn=[];
 for(const k of KEYS){const D=L[k];const name=wb.SheetNames.find(n=>norm(n)===norm(D.sheet));if(!name)continue;
  const aoa=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true,defval:''});
  const want=D.fields.map(f=>[norm(f.l),norm(f.k)]);let hi=-1,map=null;
  for(let i=0;i<Math.min(15,aoa.length);i++){const row=aoa[i].map(norm);const m=D.fields.map((f,j)=>row.findIndex(c=>c&&(c===want[j][0]||c===want[j][1])));if(m.filter(x=>x>=0).length>=2){hi=i;map=m;break}}
  if(hi<0){warn.push(`${D.sheet}: heading row not found, sheet skipped.`);continue}
  const out=[];let seq=Date.now();aoa.slice(hi+1).forEach((row,ri)=>{if(row.every(c=>String(c).trim()===''))return;const r={};let bad='';
   D.fields.forEach((f,j)=>{const v=map[j]>=0?row[map[j]]:'';if(f.t==='date'){const d=parseDate(v);if(d===null){bad=bad||`date “${v}” not understood`;r[f.k]=''}else r[f.k]=d}
    else if(f.t==='num'){const n=num(v);if(String(v).trim()!==''&&n===null)bad=bad||`“${v}” is not a number`;r[f.k]=n==null?'':n}
    else if(f.t==='sel'){const o=f.o.find(o=>norm(o)===norm(v));r[f.k]=o||(v===''?f.o[0]:String(v).trim());if(v!==''&&!o)bad=bad||`“${v}” is not one of ${f.o.join('/')}`}
    else if(typeof v==='number'&&/date/i.test(f.l)){const d=parseDate(v);r[f.k]=d?fd(d):String(v)}
    else r[f.k]=String(v??'').trim()});
   const miss=D.fields.filter(f=>f.req&&(r[f.k]===''||r[f.k]==null)&&f.t!=='sel').map(f=>f.l);
   if(miss.length){warn.push(`${D.sheet} row ${hi+ri+2}: missing ${miss.join(', ')} — skipped.`);return}
   if(bad)warn.push(`${D.sheet} row ${hi+ri+2}: ${bad}.`);out.push({id:uuid(),seq:seq++,data:r})});
  found[k]=out}
 return{found,warn}}
function importDlg(){if(!canWrite())return;const dlg=$('#dlg');dlg.innerHTML=`<form method="dialog" id="imf"><div class="mh"><h2>Upload data</h2><button class="btn ghost sm" value="cancel" formnovalidate aria-label="Close">✕</button></div><div class="mb">
 <p style="margin-top:0">Rows go into <b>${esc(lab().name)}</b>. Use the Excel template (or a CSV saved from one of its sheets). <a href="assets/Laboratory-ledgers-upload-template.xlsx" download>Download the template</a>.</p>
 <label class="f"><span class="note">Choose the filled template</span><input type="file" id="imFile" accept=".xlsx,.xls,.csv" style="min-height:44px"></label><div id="imRes" style="margin-top:14px"></div></div>
 <div class="mf"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn" value="replace" id="imRep" disabled>Replace existing</button><button class="btn pri" value="append" id="imApp" disabled>Add to ledgers</button></div></form>`;
 dlg.showModal();let res=null;
 $('#imFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(!window.XLSX){$('#imRes').textContent='The Excel tool is still loading. Try again.';return}
  try{const buf=await f.arrayBuffer();let wb=XLSX.read(buf,{type:'array'});
   if(/\.csv$/i.test(f.name)){const s=wb.Sheets[wb.SheetNames[0]];const hdr=(XLSX.utils.sheet_to_json(s,{header:1})[0]||[]).map(norm);const k=KEYS.find(k=>L[k].fields.filter(f=>hdr.includes(norm(f.l))).length>=2);
    if(k){wb={SheetNames:[L[k].sheet],Sheets:{[L[k].sheet]:s}}}}
   res=readBook(wb);const ks=Object.keys(res.found);const tot=ks.reduce((a,k)=>a+res.found[k].length,0);
   $('#imRes').innerHTML=(tot?`<table class="grid"><tbody>${ks.map(k=>`<tr><td><b>${L[k].code}</b> ${esc(L[k].name)}</td><td class="r">${res.found[k].length} rows</td><td class="r note">now ${rows(k).length}</td></tr>`).join('')}</tbody></table>`:'<p class="warn">No rows found to upload. Check the sheet names and heading row match the template.</p>')+(res.warn.length?`<details style="margin-top:12px" ${tot?'':'open'}><summary class="warn">${res.warn.length} note${res.warn.length>1?'s':''} about the file</summary><ul class="note">${res.warn.slice(0,80).map(w=>`<li>${esc(w)}</li>`).join('')}</ul></details>`:'');
   $('#imRep').disabled=$('#imApp').disabled=!tot}catch(err){$('#imRes').innerHTML='<p class="warn">This file could not be read. Is it the Excel template?</p>'}};
 $('#imf').onsubmit=e=>{const a=e.submitter&&e.submitter.value;if(!res||(a!=='append'&&a!=='replace'))return;
  if(a==='replace'&&!e.submitter.dataset.sure){e.preventDefault();e.submitter.dataset.sure=1;e.submitter.textContent='Confirm: replace the ledgers found in the file';return}
  let n=0;const ops=[];
  for(const[k,list]of Object.entries(res.found)){if(!list.length&&a!=='replace')continue;
   if(a==='replace'){ops.push({op:'clear',lab:cur,ledger:k});S.data[cur][k]=[]}
   for(const it of list)rows(k).push({...it.data,id:it.id,seq:it.seq,_by:ME.id,_at:new Date().toISOString()});
   if(list.length)ops.push({op:'bulk',lab:cur,ledger:k,items:list});n+=list.length}
  outbox.push(...ops);lset(obKey(),JSON.stringify(outbox));cacheLocal();setStatus('Saving…');flush();
  toast(`${n} entries added to ${lab().name}.`);render()}}

/* ---------- backup & restore ---------- */
function backup(){const out={app:'lab-ledgers',v:2,at:new Date().toISOString(),school:S.set.school,set:S.set,labs:S.labs,data:{}};
 for(const l of S.labs){out.data[l.id]={};for(const k of KEYS)out.data[l.id][k]=rows(k,l.id).map(r=>{const d=toData(r);d.id=r.id;d.seq=r.seq;return d})}
 giveFile(`Lab ledgers backup ${today()}.json`,new Blob([JSON.stringify(out,null,1)],{type:'application/json'}))}
$('#jsonIn').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f||!isAdmin())return;
 try{const j=JSON.parse(await f.text());if(j.app!=='lab-ledgers'||!Array.isArray(j.labs))throw new Error('That file is not a ledger backup.');
  if(!navigator.onLine)throw new Error('Connect to the internet to restore a backup.');
  toast('Restoring backup…');
  // map backup labs onto this school's labs by name, creating any that are missing
  const idMap={};for(const [i,bl] of j.labs.entries()){let m=S.labs.find(l=>nk(l.name)===nk(bl.name));
   if(!m){const {data,error}=await sb.from('labs').insert({school_id:SCHOOL.id,name:bl.name,dept:bl.dept||'',sup:bl.sup||'',mgr:bl.mgr||'',sort:S.labs.length+i+1}).select('id,name,dept,sup,mgr,sort').single();if(error)throw error;S.labs.push(data);m=data}
   idMap[bl.id]=m.id}
  const ops=[];for(const [bid,led] of Object.entries(j.data||{})){const lid=idMap[bid];if(!lid)continue;
   for(const k of KEYS){const list=(led[k]||[]).map(r=>{const d={...r};delete d.id;delete d.seq;return{id:uuid(),seq:r.seq||Date.now(),data:d}});
    ops.push({op:'clear',lab:lid,ledger:k});S.data[lid]=S.data[lid]||{};S.data[lid][k]=list.map(it=>({...it.data,id:it.id,seq:it.seq}));if(list.length)ops.push({op:'bulk',lab:lid,ledger:k,items:list})}}
  outbox.push(...ops);lset(obKey(),JSON.stringify(outbox));cacheLocal();$('#dlg').open&&$('#dlg').close();render();await flush();toast('Backup restored.')}
 catch(err){toast(errText(err))}};

/* ---------- wiring ---------- */
$('#labSel').onchange=e=>{cur=e.target.value;lset('ll.cur',cur);flt.art='';render()};
$('#bImport').onclick=importDlg;$('#bSettings').onclick=()=>settings();$('#bMe').onclick=()=>settings('me');
sb.auth.onAuthStateChange((ev)=>{if(ev==='PASSWORD_RECOVERY'){recovering=true;newPasswordScreen()}if(ev==='SIGNED_IN'&&atSignIn&&!recovering)start()});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
start();
})();
