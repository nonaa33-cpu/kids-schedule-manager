import {useEffect,useState} from 'react';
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
  return <main className="auth"><section className="login-card"><div className="eyebrow">FAMILY LEARNING</div><h1>우리집 스케줄</h1><p className="muted">부모 계정으로 로그인해 주세요.</p><form onSubmit={submit}><label>이메일<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'로그인 중…':'로그인'}</button></form></section></main>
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
  return <main className="page"><header className="topbar"><div><div className="eyebrow">FAMILY LEARNING</div><h1>우리집 스케줄</h1></div><button className="quiet" onClick={()=>supabase.auth.signOut()}>로그아웃</button></header><section className="welcome"><div><span className="muted">부모 관리 화면</span><h2>아이들의 일정을 관리해요.</h2><small>{session.user.email}</small></div><div className="mark">家</div></section>{error&&<p className="error notice">{error}</p>}{notice&&<p className="success notice">{notice}</p>}<section className="section"><div className="heading"><div><div className="eyebrow">CHILDREN</div><h2>아이</h2></div><span className="count">{children.length}명</span></div><div className="children">{children.map(c=><article className="child" key={c.id}><b>{c.id}</b><span>{c.display_name}</span></article>)}</div></section><section className="section"><div className="heading"><div><div className="eyebrow">RECURRING SCHEDULES</div><h2>반복 일정</h2></div><button className="primary add-button" onClick={()=>setEditor(editor===false?null:false)}>{editor===false?'닫기':'+ 일정 등록'}</button></div>{editor!==null&&<Editor key={editor?.id||'new'} children={children} initial={editor||null} onCancel={()=>setEditor(null)} onSaved={saved}/>}<div className="filter-tabs">{[['active','진행 중'],['inactive','중지됨'],['all','전체']].map(([v,t])=><button key={v} className={filter===v?'chosen':''} onClick={()=>setFilter(v)}>{t}</button>)}</div>{loading?<p className="empty">불러오는 중입니다…</p>:<div className="schedule-list">{shown.map(s=><article className={`schedule ${s.is_active?'':'inactive'}`} key={s.id}><span className="child-tag">{s.child_id}</span><div className="schedule-name"><b>{s.subject}</b><small>{(s.default_weekdays||[]).slice().sort((a,b)=>a-b).map(d=>DAYS[d-1]).join(' · ')} · {s.start_date}{s.end_date?' ~ '+s.end_date:''}</small>{s.default_content&&<small className="content-preview">{s.default_content}</small>}</div><span className="time">{s.default_time?.slice(0,5)||'시간 미정'}</span><div className="schedule-actions"><button className="text-button" onClick={()=>{setDetails(null);setEditor(s)}}>수정</button><button className="text-button" onClick={()=>{setEditor(null);setDetails(details===s.id?null:s.id)}}>주별·날짜별 관리</button><button className="text-button" onClick={()=>active(s)}>{s.is_active?'중지':'재개'}</button></div>{details===s.id&&<ScheduleDetails schedule={s} onClose={()=>setDetails(null)} onChanged={()=>setNotice('날짜별 일정에 변경 사항을 반영했습니다.')}/>}</article>)}{!shown.length&&<p className="empty">{filter==='active'?'진행 중인 반복 일정이 없습니다.':'해당하는 반복 일정이 없습니다.'}</p>}</div>}</section><footer>날짜별 일정은 현재 주와 다음 3주까지 자동으로 준비됩니다. 완료·연기·개별 수정 기록은 반복 규칙 변경으로 덮어쓰지 않습니다.</footer></main>
}

export default function App(){
  const[session,setSession]=useState(null),[checking,setChecking]=useState(true);
  useEffect(()=>{
    if(!configured){setChecking(false);return}
    let alive=true;
    let timer;
    const timeout=new Promise(resolve=>{timer=window.setTimeout(()=>resolve({data:{session:null},timedOut:true}),5000)});
    const sessionCheck=supabase.auth.getSession().catch(error=>({data:{session:null},error}));
    Promise.race([sessionCheck,timeout]).then(result=>{
      window.clearTimeout(timer);
      if(!alive)return;
      if(result.error)console.warn('Could not restore Supabase session:',result.error);
      if(result.timedOut)console.warn('Supabase session check timed out; showing login form.');
      setSession(result.data.session);
      setChecking(false);
    });
    const{data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>{if(alive)setSession(s)});
    return()=>{alive=false;window.clearTimeout(timer);subscription.unsubscribe()};
  },[]);
  if(!configured)return <main className="auth"><section className="login-card"><div className="eyebrow">SETUP REQUIRED</div><h1>Supabase 연결 설정이 필요합니다.</h1><p className="muted">배포 환경에 Supabase URL과 publishable key를 등록해 주세요.</p></section></main>;
  if(checking)return <main className="auth"><p className="muted">로그인 상태를 확인하고 있습니다…</p></main>;
  return session?<Dashboard session={session}/>:<Login onLogin={setSession}/>
}
