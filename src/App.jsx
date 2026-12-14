import React,{useEffect,useState} from 'react';
import {configured,supabase} from './lib/supabase.js';
import {syncScheduleOccurrences,localDateString} from './lib/occurrences.js';

const DAYS=['월','화','수','목','금','토','일'];
const today=()=>localDateString();
const blank=()=>({child_id:'',subject:'',default_weekdays:[1,3,5],default_time:'',default_content:'',start_date:today(),end_date:''});
const pad=n=>String(n).padStart(2,'0');
function addDays(iso,amount){const d=new Date(`${iso}T00:00:00.000Z`);d.setUTCDate(d.getUTCDate()+amount);return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`}
function mondayOf(iso){const d=new Date(`${iso}T00:00:00.000Z`);return addDays(iso,1-((d.getUTCDay()||7)))}
function weekLabel(iso){return `${iso} 주간`}

function Login({onLogin}){
  const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e){e.preventDefault();setBusy(true);setError('');const{data,error}=await supabase.auth.signInWithPassword({email,password});setBusy(false);if(error)setError('로그인 정보를 확인해 주세요.');else onLogin(data.session)}
  return <main className="auth"><section className="login-card"><div className="brand-tagline">조금씩, 꾸준히</div><h1>내가 만드는 하루</h1><p className="muted">부모 계정으로 로그인해 주세요.</p><form onSubmit={submit}><label>이메일<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'로그인 중…':'로그인'}</button></form></section></main>
}

function Editor({children,initial,onCancel,onSaved}){
  const[f,setF]=useState(()=>initial?{...initial,default_time:initial.default_time?.slice(0,5)||'',end_date:initial.end_date||''}:blank()),[busy,setBusy]=useState(false),[error,setError]=useState('');
  function set(k,v){setF(o=>({...o,[k]:v}))}
  function day(n){set('default_weekdays',f.default_weekdays.includes(n)?f.default_weekdays.filter(x=>x!==n):[...f.default_weekdays,n].sort((a,b)=>a-b))}
  async function submit(e){
    e.preventDefault();if(!f.default_weekdays.length){setError('반복 요일을 하나 이상 선택해 주세요.');return}
    if(f.end_date&&f.end_date<f.start_date){setError('종료일을 시작일 이후로 설정해 주세요.');return}
    setBusy(true);setError('');
    const payload={child_id:f.child_id,subject:f.subject.trim(),default_weekdays:f.default_weekdays,default_time:f.default_time||null,default_content:f.default_content.trim()||null,start_date:f.start_date,end_date:f.end_date||null};
    const result=initial?await supabase.from('schedules').update(payload).eq('id',initial.id):await supabase.from('schedules').insert(payload);
    setBusy(false);if(result.error)setError('저장하지 못했습니다. 입력값과 권한을 확인해 주세요.');else onSaved()
  }
  return <form className="schedule-form" onSubmit={submit}><div className="eyebrow">{initial?'EDIT SCHEDULE':'NEW SCHEDULE'}</div><h3>{initial?'반복 일정 수정':'새 반복 일정 등록'}</h3><div className="form-grid"><label>아이<select value={f.child_id} onChange={e=>set('child_id',e.target.value)} required><option value="">선택해 주세요</option>{children.map(c=><option key={c.id} value={c.id}>{c.display_name} ({c.id})</option>)}</select></label><label>과목 / 활동<input value={f.subject} onChange={e=>set('subject',e.target.value)} placeholder="예: 수학 공부" required maxLength="80"/></label><fieldset className="weekday-field"><legend>반복 요일</legend><div className="weekday-options">{DAYS.map((d,i)=><label className={f.default_weekdays.includes(i+1)?'day selected':'day'} key={d}><input type="checkbox" checked={f.default_weekdays.includes(i+1)} onChange={()=>day(i+1)}/>{d}</label>)}</div></fieldset><label>기본 시간 <small>선택</small><input type="time" value={f.default_time} onChange={e=>set('default_time',e.target.value)}/></label><label>시작일<input type="date" value={f.start_date} onChange={e=>set('start_date',e.target.value)} required/></label><label>종료일 <small>없으면 계속 반복</small><input type="date" min={f.start_date} value={f.end_date} onChange={e=>set('end_date',e.target.value)}/></label><label className="wide">기본 학습 내용 <small>선택</small><textarea rows="3" value={f.default_content} onChange={e=>set('default_content',e.target.value)} placeholder="아이에게 보여줄 안내나 학습 내용을 입력하세요."/></label></div>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={onCancel}>취소</button><button className="primary" disabled={busy}>{busy?'저장 중…':'저장하기'}</button></div></form>
}

function ScheduleDetails({schedule,onClose,onChanged}){
  const[weekDate,setWeekDate]=useState(today()),[weekdays,setWeekdays]=useState(schedule.default_weekdays||[]),[hasOverride,setHasOverride]=useState(false),[occurrences,setOccurrences]=useState([]),[editing,setEditing]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const weekStart=mondayOf(weekDate);
  const windowStart=mondayOf(today());
  const windowEnd=addDays(windowStart,27);

  async function load(){
    setLoading(true);setError('');
    const [o,v]=await Promise.all([
      supabase.from('schedule_week_overrides').select('week_start_date,weekdays').eq('schedule_id',schedule.id).eq('week_start_date',weekStart).maybeSingle(),
      supabase.from('schedule_occurrences').select('id,original_date,scheduled_date,scheduled_time,scheduled_content,status,is_customized,updated_by').eq('schedule_id',schedule.id).gte('original_date',windowStart).lte('original_date',windowEnd).order('original_date')
    ]);
    if(o.error||v.error){setError('주별 설정 또는 날짜별 일정을 불러오지 못했습니다.')}
    else{setHasOverride(!!o.data);setWeekdays(o.data?.weekdays||schedule.default_weekdays||[]);setOccurrences(v.data||[])}
    setLoading(false)
  }
  useEffect(()=>{load()},[schedule.id,weekStart]);
  function toggleDay(n){setWeekdays(old=>old.includes(n)?old.filter(x=>x!==n):[...old,n].sort((a,b)=>a-b))}
  async function saveWeek(e){
    e.preventDefault();if(!weekdays.length){setError('요일을 하나 이상 선택해 주세요.');return}
    setBusy(true);setError('');setNotice('');
    const {error:saveError}=await supabase.from('schedule_week_overrides').upsert({schedule_id:schedule.id,child_id:schedule.child_id,week_start_date:weekStart,weekdays},{onConflict:'schedule_id,week_start_date'});
    if(saveError){setError('주별 요일을 저장하지 못했습니다.')}
    else{try{if(schedule.is_active)await syncScheduleOccurrences(supabase,[schedule]);setNotice('선택한 주의 반복 요일을 변경했습니다.');await load();onChanged()}catch(err){console.error(err);setError('요일은 저장했지만 날짜별 일정을 갱신하지 못했습니다.')}}
    setBusy(false)
  }
  async function resetWeek(){
    setBusy(true);setError('');setNotice('');
    const {error:deleteError}=await supabase.from('schedule_week_overrides').delete().eq('schedule_id',schedule.id).eq('week_start_date',weekStart);
    if(deleteError)setError('주별 설정을 초기화하지 못했습니다.');
    else{try{if(schedule.is_active)await syncScheduleOccurrences(supabase,[schedule]);setNotice('해당 주를 기본 반복 요일로 되돌렸습니다.');await load();onChanged()}catch(err){console.error(err);setError('설정은 초기화했지만 날짜별 일정을 갱신하지 못했습니다.')}}
    setBusy(false)
  }
  async function saveOccurrence(e){
    e.preventDefault();if(!editing?.scheduled_date){setError('예정 날짜를 입력해 주세요.');return}
    setBusy(true);setError('');setNotice('');
    const {error:updateError}=await supabase.from('schedule_occurrences').update({
      scheduled_date:editing.scheduled_date,
      scheduled_time:editing.scheduled_time||null,
      scheduled_content:editing.scheduled_content?.trim()||null,
      is_customized:true,
      updated_by:'parent'
    }).eq('id',editing.id);
    if(updateError)setError('날짜별 일정을 저장하지 못했습니다.');
    else{setNotice('날짜별 일정을 수정했습니다.');setEditing(null);await load();onChanged()}
    setBusy(false)
  }
  return <section className="details-panel">
    <div className="details-heading"><div><div className="eyebrow">WEEK & DATE SETTINGS</div><h3>{schedule.subject} 상세 일정</h3></div><button className="quiet" onClick={onClose}>닫기</button></div>
    <form className="week-editor" onSubmit={saveWeek}>
      <div className="subheading"><b>주별 반복 요일</b><small>선택한 주에만 적용됩니다.</small></div>
      <label className="week-picker">기준 날짜<input type="date" value={weekDate} onChange={e=>setWeekDate(e.target.value)}/></label>
      <p className="week-range">{weekLabel(weekStart)} · {weekStart} ~ {addDays(weekStart,6)}</p>
      <div className="weekday-options">{DAYS.map((d,i)=><label className={weekdays.includes(i+1)?'day selected':'day'} key={d}><input type="checkbox" checked={weekdays.includes(i+1)} onChange={()=>toggleDay(i+1)}/>{d}</label>)}</div>
      <div className="form-actions"><button type="button" className="quiet" disabled={busy||!hasOverride} onClick={resetWeek}>기본 요일로 초기화</button><button className="primary" disabled={busy}>{busy?'저장 중…':'이 주에 적용'}</button></div>
    </form>
    <div className="occurrence-section"><div className="subheading"><b>날짜별 일정 수정</b><small>원래 반복 날짜는 유지되고, 예정 날짜·시간·내용만 변경됩니다.</small></div>
      {loading?<p className="empty">날짜별 일정을 불러오는 중입니다…</p>:occurrences.length===0?<p className="empty">현재 4주 범위에 생성된 날짜별 일정이 없습니다.</p>:<div className="occurrence-list">{occurrences.map(row=><article className="occurrence-row" key={row.id}>
        <div className="occurrence-meta"><b>{row.original_date}</b><span>{row.status==='completed'?'완료':row.status==='postponed'?'연기':row.status==='skipped'?'건너뜀':row.status==='cancelled'?'취소':'예정'}{row.is_customized?' · 개별 수정':''}</span></div>
        <div className="occurrence-summary"><span>예정: {row.scheduled_date}</span><span>{row.scheduled_time?.slice(0,5)||'시간 미정'}</span>{row.scheduled_content&&<small>{row.scheduled_content}</small>}</div>
        <button className="text-button" onClick={()=>{setEditing({...row,scheduled_time:row.scheduled_time?.slice(0,5)||'',scheduled_content:row.scheduled_content||''});setError('')}}>수정</button>
        {editing?.id===row.id&&<form className="occurrence-edit" onSubmit={saveOccurrence}><label>예정 날짜<input type="date" value={editing.scheduled_date} onChange={e=>setEditing(v=>({...v,scheduled_date:e.target.value}))} required/></label><label>시간<input type="time" value={editing.scheduled_time} onChange={e=>setEditing(v=>({...v,scheduled_time:e.target.value}))}/></label><label className="wide">학습 내용<textarea rows="2" value={editing.scheduled_content} onChange={e=>setEditing(v=>({...v,scheduled_content:e.target.value}))}/></label><div className="form-actions"><button type="button" className="quiet" onClick={()=>setEditing(null)}>취소</button><button className="primary" disabled={busy}>저장</button></div></form>}
      </article>)}</div>}
    </div>
    {error&&<p className="error">{error}</p>}{notice&&<p className="success">{notice}</p>}
  </section>
}


function DeviceManager({session}){
 const [devices,setDevices]=useState([]),[name,setName]=useState('아이 태블릿'),[token,setToken]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const headers={Authorization:'Bearer '+session.access_token};
 async function load(){const {data,error}=await supabase.functions.invoke('kids-device-api',{body:{action:'list_devices'},headers});if(error||data?.error)setError(data?.error||'기기 목록을 불러오지 못했습니다.');else setDevices((data.devices||[]).filter(d=>d.is_active));}
 useEffect(()=>{load()},[]);
 async function issue(e){e.preventDefault();setLoading(true);setError('');const {data,error}=await supabase.functions.invoke('kids-device-api',{body:{action:'issue_device',device_name:name},headers});setLoading(false);if(error||data?.error)setError(data?.error||'기기 등록에 실패했습니다.');else{setToken(data.token);load();}}
 async function revoke(id){if(!confirm('이 기기의 접근을 해제할까요?'))return;const {data,error}=await supabase.functions.invoke('kids-device-api',{body:{action:'revoke_device',device_id:id},headers});if(error||data?.error)setError(data?.error||'접근 해제에 실패했습니다.');else load();}
 return <section className="section"><div className="heading"><div><div className="eyebrow">CHILD DEVICES</div><h2>아이 기기 관리</h2></div></div><div className="device-setup"><form className="device-form" onSubmit={issue}><label>새 기기 이름<input value={name} onChange={e=>setName(e.target.value)} required maxLength="80"/></label><button className="primary" disabled={loading}>{loading?'등록 중…':'아이 기기 등록'}</button></form>{token&&<div className="token-panel"><b>기기 인증 코드</b><p>이 코드는 한 번만 표시됩니다. 아이 기기에 입력해 주세요.</p><code>{token}</code><button type="button" className="quiet" onClick={()=>navigator.clipboard?.writeText(token)}>인증 코드 복사</button></div>}</div>{error&&<p className="error">{error}</p>}<div className="device-list">{devices.map(d=><article className="device-row" key={d.id}><div><b>{d.device_name}</b><small>{d.is_active?'사용 가능':'접근 해제됨'}</small></div>{d.is_active&&<button className="text-button" onClick={()=>revoke(d.id)}>접근 해제</button>}</article>)}</div></section>
}

function ChildApp(){
 const [token,setToken]=useState(()=>localStorage.getItem('kids_device_token')||''),[children,setChildren]=useState([]),[childId,setChildId]=useState(''),[items,setItems]=useState([]),[notes,setNotes]=useState([]);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[subject,setSubject]=useState(''),[noteTitle,setNoteTitle]=useState(''),[content,setContent]=useState('');
 const date=localDateString();
 async function call(action,extra={}){const {data,error}=await supabase.functions.invoke('kids-device-api',{body:Object.assign({action},extra),headers:{Authorization:'Bearer '+token}});if(error)throw new Error('서버에 연결하지 못했습니다.');if(data?.error)throw new Error(data.error);return data;}
 useEffect(()=>{if(!token)return;let cancelled=false;(async()=>{try{const d=await call('child_init');if(!cancelled)setChildren(d.children||[]);}catch(e){if(!cancelled){localStorage.removeItem('kids_device_token');setToken('');setError(e.message||'기기 인증을 확인해 주세요.');}}})();return()=>{cancelled=true;};},[]);
 async function connect(e){e.preventDefault();setLoading(true);setError('');try{const d=await call('child_init');setChildren(d.children||[]);localStorage.setItem('kids_device_token',token);setNotice('기기가 연결됐어요.');}catch(e){setError(e.message);localStorage.removeItem('kids_device_token');}setLoading(false);}
 async function loadChild(id){setChildId(id);setLoading(true);setError('');try{const a=await call('child_today',{child_id:id,date});const n=await call('child_notes',{child_id:id,date});setItems(a.occurrences||[]);setNotes(n.notes||[]);}catch(e){setError(e.message);}setLoading(false);}
 async function update(id,status){try{await call('child_update_occurrence',{child_id:childId,occurrence_id:id,status});await loadChild(childId);setNotice(status==='completed'?'완료했어요!':status==='postponed'?'나중에 하기로 했어요.':'건너뛰기로 했어요.');}catch(e){setError(e.message);}}
 async function saveNote(e){e.preventDefault();try{await call('child_create_note',{child_id:childId,subject,title:noteTitle,content,record_date:date});setSubject('');setNoteTitle('');setContent('');await loadChild(childId);setNotice('배움 노트를 저장했어요.');}catch(e){setError(e.message);}}
 function disconnect(){localStorage.removeItem('kids_device_token');setToken('');setChildren([]);setChildId('');setItems([]);setNotes([]);}
 if(!token)return <main className="child-page"><header className="child-brand"><div className="brand-tagline">조금씩, 꾸준히</div><h1>내가 만드는 하루</h1></header><section className="child-card"><h2>기기를 연결해 주세요</h2><p className="muted">부모님이 등록한 기기 인증 코드를 입력해 주세요.</p><form onSubmit={connect}><label>기기 인증 코드<textarea rows="3" value={token} onChange={e=>setToken(e.target.value.trim())} required/></label><button className="primary" disabled={loading}>기기 연결하기</button></form>{error&&<p className="error">{error}</p>}</section></main>;
 return <main className="child-page"><header className="child-brand"><div className="brand-tagline">조금씩, 꾸준히</div><h1>내가 만드는 하루</h1><div className="child-top-actions"><span>{date}</span><button className="quiet" onClick={disconnect}>기기 연결 해제</button></div></header>{!children.length?<section className="child-card"><p>연결된 아이가 없습니다.</p><button className="quiet" onClick={disconnect}>다시 연결하기</button></section>:<><section className="child-card"><label>누구의 하루인가요?<select value={childId} onChange={e=>loadChild(e.target.value)}><option value="">아이를 선택해 주세요</option>{children.map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}</select></label></section>{childId&&<><section className="child-card"><div className="child-section-title"><h2>오늘 할 일</h2><span>{items.length}개</span></div>{loading?<p className="empty">불러오는 중이에요…</p>:items.length===0?<p className="empty">오늘은 할 일이 없어요!</p>:items.map(item=><article className="child-task" key={item.id}><div className="child-task-date">{item.scheduled_date===date?'오늘':item.scheduled_date} · {item.scheduled_time?.slice(0,5)||'시간 미정'}</div><h3>{item.schedule?.subject||'할 일'}</h3>{item.scheduled_content&&<p>{item.scheduled_content}</p>}<div className="child-task-actions"><button className="primary" onClick={()=>update(item.id,'completed')}>완료했어요</button><button className="quiet" onClick={()=>update(item.id,'postponed')}>나중에 할게요</button><button className="text-button" onClick={()=>update(item.id,'skipped')}>건너뛸게요</button></div></article>)}</section><section className="child-card"><h2>오늘의 배움 노트</h2><form className="child-note-form" onSubmit={saveNote}><label>과목<input value={subject} onChange={e=>setSubject(e.target.value)} required placeholder="예: 수학"/></label><label>제목 <small>선택</small><input value={noteTitle} onChange={e=>setNoteTitle(e.target.value)} placeholder="오늘 배운 내용"/></label><label>오늘 배운 내용을 세 줄 이상 써 보세요.<textarea rows="5" value={content} onChange={e=>setContent(e.target.value)} required placeholder="오늘 무엇을 배웠나요?&#10;새롭게 알게 된 점은 무엇인가요?&#10;더 궁금한 점은 무엇인가요?"/></label><button className="primary">배움 노트 저장하기</button></form>{notes.map(n=><article className="child-note" key={n.id}><b>{n.subject}{n.title?' · '+n.title:''}</b><p>{n.content}</p></article>)}</section></>}</>}{error&&<p className="error">{error}</p>}{notice&&<p className="success">{notice}</p>}</main>;
}

function Dashboard({session}){
  const[children,setChildren]=useState([]),[schedules,setSchedules]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[editor,setEditor]=useState(null),[details,setDetails]=useState(null),[filter,setFilter]=useState('active');
  async function load(){
    setLoading(true);setError('');
    const[c,s]=await Promise.all([supabase.from('children').select('id,display_name').order('id'),supabase.from('schedules').select('id,child_id,subject,default_weekdays,default_time,default_content,start_date,end_date,is_active').order('created_at',{ascending:false})]);
    if(c.error||s.error)setError('데이터를 불러오지 못했습니다. 연결과 권한을 확인해 주세요.');
    else{setChildren(c.data||[]);setSchedules(s.data||[]);try{await syncScheduleOccurrences(supabase,s.data||[])}catch(err){console.error(err);setError('날짜별 일정을 생성하지 못했습니다. 데이터 권한과 연결을 확인해 주세요.')}}
    setLoading(false)
  }
  useEffect(()=>{load()},[]);
  async function active(s){const{error}=await supabase.from('schedules').update({is_active:!s.is_active}).eq('id',s.id);if(error){setError('일정 상태를 변경하지 못했습니다.');return}setNotice(s.is_active?'반복 일정을 중지했습니다.':'반복 일정을 다시 활성화했습니다.');await load()}
  function saved(){setEditor(null);setNotice('반복 규칙을 저장하고 날짜별 일정을 확인했습니다.');load()}
  const shown=schedules.filter(s=>filter==='all'||(filter==='active'?s.is_active:!s.is_active));
  return <main className="page"><header className="topbar"><div><div className="brand-tagline">조금씩, 꾸준히</div><h1>내가 만드는 하루</h1></div><div className="topbar-actions"><span className="admin-tag">관리용</span><button className="quiet" onClick={()=>supabase.auth.signOut()}>로그아웃</button></div></header><section className="welcome"><div><span className="muted">부모 관리 화면</span><h2>아이들의 일정을 관리해요.</h2><small>{session.user.email}</small></div><div className="mark">家</div></section>{error&&<p className="error notice">{error}</p>}{notice&&<p className="success notice">{notice}</p>}<DeviceManager session={session}/><section className="section"><div className="heading"><div><div className="eyebrow">CHILDREN</div><h2>아이</h2></div><span className="count">{children.length}명</span></div><div className="children">{children.map(c=><article className="child" key={c.id}><b>{c.id}</b><span>{c.display_name}</span></article>)}</div></section><section className="section"><div className="heading"><div><div className="eyebrow">RECURRING SCHEDULES</div><h2>반복 일정</h2></div><button className="primary add-button" onClick={()=>setEditor(editor===false?null:false)}>{editor===false?'닫기':'+ 일정 등록'}</button></div>{editor!==null&&<Editor key={editor?.id||'new'} children={children} initial={editor||null} onCancel={()=>setEditor(null)} onSaved={saved}/>}<div className="filter-tabs">{[['active','진행 중'],['inactive','중지됨'],['all','전체']].map(([v,t])=><button key={v} className={filter===v?'chosen':''} onClick={()=>setFilter(v)}>{t}</button>)}</div>{loading?<p className="empty">불러오는 중입니다…</p>:<div className="schedule-list">{shown.map(s=><article className={`schedule ${s.is_active?'':'inactive'}`} key={s.id}><span className="child-tag">{s.child_id}</span><div className="schedule-name"><b>{s.subject}</b><small>{(s.default_weekdays||[]).slice().sort((a,b)=>a-b).map(d=>DAYS[d-1]).join(' · ')} · {s.start_date}{s.end_date?' ~ '+s.end_date:''}</small>{s.default_content&&<small className="content-preview">{s.default_content}</small>}</div><span className="time">{s.default_time?.slice(0,5)||'시간 미정'}</span><div className="schedule-actions"><button className="text-button" onClick={()=>{setDetails(null);setEditor(s)}}>수정</button><button className="text-button" onClick={()=>{setEditor(null);setDetails(details===s.id?null:s.id)}}>주별·날짜별 관리</button><button className="text-button" onClick={()=>active(s)}>{s.is_active?'중지':'재개'}</button></div>{details===s.id&&<ScheduleDetails schedule={s} onClose={()=>setDetails(null)} onChanged={()=>setNotice('날짜별 일정에 변경 사항을 반영했습니다.')}/>}</article>)}{!shown.length&&<p className="empty">{filter==='active'?'진행 중인 반복 일정이 없습니다.':'해당하는 반복 일정이 없습니다.'}</p>}</div>}</section><footer>날짜별 일정은 현재 주와 다음 3주까지 자동으로 준비됩니다. 완료·연기·개별 수정 기록은 반복 규칙 변경으로 덮어쓰지 않습니다.</footer></main>
}

export default function App(){
  const[session,setSession]=useState(null);
  if(!configured)return <main className="auth"><section className="login-card"><div className="eyebrow">SETUP REQUIRED</div><h1>Supabase 연결 설정이 필요합니다.</h1><p className="muted">배포 환경에 Supabase URL과 publishable key를 등록해 주세요.</p></section></main>;
  if(new URLSearchParams(window.location.search).get('mode')==='child')return <ChildApp/>;return session?<Dashboard session={session}/>:<Login onLogin={setSession}/>;
}
