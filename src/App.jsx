import React,{useEffect,useMemo,useRef,useState} from 'react';
import {configured,supabase} from './lib/supabase.js';
import {syncScheduleOccurrences,localDateString} from './lib/occurrences.js';

const DAYS=['월','화','수','목','금','토','일'];
const SUBJECTS=['국어','영어','수학','과학','사회','예술·체육','기타'];
const childLabel=id=>({SB:'승빈',SJ:'승준'}[id]||id);
const today=()=>localDateString();
const blank=()=>({child_id:'',subject:'',activity_name:'',default_weekdays:[],default_time:'',default_content:'',start_date:today(),end_date:''});
const pad=n=>String(n).padStart(2,'0');
function addDays(iso,amount){const d=new Date(`${iso}T00:00:00.000Z`);d.setUTCDate(d.getUTCDate()+amount);return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`}
function subtractMonths(iso,months){const [year,month,day]=iso.split('-').map(Number);const target=new Date(Date.UTC(year,month-1-months,1));const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();target.setUTCDate(Math.min(day,last));return target.toISOString().slice(0,10)}
function mondayOf(iso){const d=new Date(`${iso}T00:00:00.000Z`);return addDays(iso,1-((d.getUTCDay()||7)))}
function weekLabel(iso){return `${iso} 주간`}

function Login({onLogin}){
  const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e){e.preventDefault();setBusy(true);setError('');const{data,error}=await supabase.auth.signInWithPassword({email,password});setBusy(false);if(error)setError('로그인 정보를 확인해 주세요.');else onLogin(data.session)}
  return <main className="auth"><section className="login-card"><h1>우리집 학습 관리</h1><p className="muted">부모 계정으로 로그인해 주세요.</p><form onSubmit={submit}><label>이메일<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'로그인 중…':'로그인'}</button></form></section></main>
}

function Editor({children,initial,onCancel,onSaved}){
  const[f,setF]=useState(()=>initial?{...initial,activity_name:initial.activity_name||'',default_time:initial.default_time?.slice(0,5)||'',end_date:initial.end_date||''}:blank()),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const[isRecurring,setIsRecurring]=useState(()=>!!initial&&initial.start_date!==initial.end_date);
  const timeInput=useRef(null),startInput=useRef(null),endInput=useRef(null);
  function openPicker(ref){try{if(ref.current?.showPicker)ref.current.showPicker();else ref.current?.focus()}catch{ref.current?.focus()}}
  function set(k,v){setF(o=>({...o,[k]:v}))}
  function day(n){set('default_weekdays',f.default_weekdays.includes(n)?f.default_weekdays.filter(x=>x!==n):[...f.default_weekdays,n].sort((a,b)=>a-b))}
  async function submit(e){
    e.preventDefault();
    if(isRecurring&&!f.default_weekdays.length){setError('반복 요일을 하나 이상 선택해 주세요.');return}
    if(isRecurring&&f.end_date&&f.end_date<f.start_date){setError('종료일을 시작일 이후로 설정해 주세요.');return}
    setBusy(true);setError('');
    const weekday=new Date(f.start_date+'T00:00:00').getDay()||7;
    const payload={child_id:f.child_id,subject:f.subject,activity_name:f.activity_name.trim()||null,default_weekdays:isRecurring?f.default_weekdays:[weekday],default_time:f.default_time||null,default_content:f.default_content.trim()||null,start_date:f.start_date,end_date:isRecurring?(f.end_date||null):f.start_date};
    const result=initial?await supabase.from('schedules').update(payload).eq('id',initial.id):await supabase.from('schedules').insert(payload);
    setBusy(false);if(result.error)setError('저장하지 못했습니다. 입력값과 권한을 확인해 주세요.');else onSaved()
  }
  return <form className="schedule-form" onSubmit={submit}><div className="eyebrow">{initial?'EDIT SCHEDULE':'NEW SCHEDULE'}</div><h3>{initial?'일정 수정':'새 일정 등록'}</h3><div className="form-grid"><label>아이<select value={f.child_id} onChange={e=>set('child_id',e.target.value)} required><option value="">선택해 주세요</option>{children.map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}</select></label><label>과목<select value={f.subject} onChange={e=>set('subject',e.target.value)} required><option value="">과목을 선택해 주세요</option>{SUBJECTS.map(subject=><option key={subject} value={subject}>{subject}</option>)}</select></label><label>활동명<input value={f.activity_name} onChange={e=>set('activity_name',e.target.value)} placeholder="예: 사고력 수학, 연산" maxLength="80"/></label><label className="picker-label" onClick={e=>{if(e.target!==startInput.current)openPicker(startInput)}}>{isRecurring?'시작일':'일정 날짜'}<input ref={startInput} type="date" value={f.start_date} onChange={e=>set('start_date',e.target.value)} required/></label><label className="recurring-toggle wide"><input type="checkbox" checked={isRecurring} onChange={e=>{const checked=e.target.checked;setIsRecurring(checked);if(checked&&!f.default_weekdays.length){const weekday=new Date(f.start_date+'T00:00:00').getDay()||7;set('default_weekdays',[weekday])}}}/> 반복 일정으로 등록</label>{isRecurring&&<><fieldset className="weekday-field"><legend>반복 요일</legend><div className="weekday-options">{DAYS.map((d,i)=><label className={f.default_weekdays.includes(i+1)?'day selected':'day'} key={d}><input type="checkbox" checked={f.default_weekdays.includes(i+1)} onChange={()=>day(i+1)}/>{d}</label>)}</div></fieldset><label className="picker-label" onClick={e=>{if(e.target!==endInput.current)openPicker(endInput)}}>종료일 <small>없으면 계속 반복</small><input ref={endInput} type="date" min={f.start_date} value={f.end_date} onChange={e=>set('end_date',e.target.value)}/></label></>}<label className="picker-label" onClick={e=>{if(e.target!==timeInput.current)openPicker(timeInput)}}>시간 <small>선택</small><input ref={timeInput} type="time" value={f.default_time} onChange={e=>set('default_time',e.target.value)}/></label><label className="wide">기본 학습 내용 <small>선택</small><textarea rows="3" value={f.default_content} onChange={e=>set('default_content',e.target.value)} placeholder="아이에게 보여줄 안내나 학습 내용을 입력하세요."/></label></div>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={onCancel}>취소</button><button className="primary" disabled={busy}>{busy?'저장 중…':'저장하기'}</button></div></form>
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
    <div className="details-heading"><div><div className="eyebrow">WEEK & DATE SETTINGS</div><h3>{schedule.subject}{schedule.activity_name?' · '+schedule.activity_name:''} 상세 일정</h3></div><button className="quiet" onClick={onClose}>닫기</button></div>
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
    {(error||notice)&&<div className="reward-modal-backdrop reward-alert-backdrop" role="presentation" onMouseDown={()=>{setError('');setNotice('')}}><section className="reward-modal reward-alert-modal" role="alertdialog" aria-modal="true"><div className="reward-modal-heading"><h2>{error?'확인해 주세요':'알림'}</h2></div><p className={error?'error':'success'}>{error||notice}</p><div className="form-actions"><button type="button" className="primary" onClick={()=>{setError('');setNotice('')}}>확인</button></div></section></div>}
  </section>
}


function ChildApp(){
 const [children,setChildren]=useState([]),[childId,setChildId]=useState('SB'),[tab,setTab]=useState('today');
 const [items,setItems]=useState([]),[weekItems,setWeekItems]=useState([]),[notes,setNotes]=useState([]),[rewardInfo,setRewardInfo]=useState({total_points:0,event_awards:[],points_history:[],bonus_points_history:[],milestones:[],monthly_awards:[],collections:[]}),[selectedBadge,setSelectedBadge]=useState(null);
 const requestRef=useRef(0);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[subject,setSubject]=useState(''),[noteTitle,setNoteTitle]=useState(''),[content,setContent]=useState(''),[noteModal,setNoteModal]=useState(false),[editingNote,setEditingNote]=useState(null),[noteBusy,setNoteBusy]=useState(false);
 useEffect(()=>{if(!notice)return;const timer=window.setTimeout(()=>setNotice(''),2500);return()=>window.clearTimeout(timer)},[notice]);
 const date=localDateString(),weekStart=mondayOf(date),weekEnd=addDays(weekStart,6);
 async function call(action,extra={}){const {data,error}=await supabase.functions.invoke('kids-device-api',{body:Object.assign({action},extra)});if(error){let message=error.message||'서버에 연결하지 못했습니다.';try{const detail=await error.context?.json();if(detail?.error)message=detail.error;}catch{}throw new Error(message);}if(data?.error)throw new Error(data.error);return data;}
 useEffect(()=>{let cancelled=false;(async()=>{try{const d=await call('child_init');if(cancelled)return;const list=d.children||[];setChildren(list);const initial=list.find(c=>c.id==='SB')?.id||list[0]?.id||'';if(initial)loadChild(initial);}catch(e){if(!cancelled)setError(e.message||'아이 목록을 불러오지 못했습니다.');}})();return()=>{cancelled=true;requestRef.current++;};},[]);

 async function loadChild(id){
  setChildId(id);setItems([]);setWeekItems([]);setNotes([]);setNotice('');setError('');
  if(!id){requestRef.current++;setLoading(false);return}
  const requestId=++requestRef.current;setLoading(true);
  try{
   const [a,w,n,r]=await Promise.all([
    call('child_today',{child_id:id,date}),
    call('child_week',{child_id:id,week_start:weekStart,week_end:weekEnd}),
    call('child_notes',{child_id:id,week_start:weekStart,week_end:weekEnd}),
    call('child_rewards',{child_id:id})
   ]);
   if(requestRef.current===requestId){setItems(a.occurrences||[]);setWeekItems(w.occurrences||[]);setNotes(n.notes||[]);setRewardInfo({total_points:r.total_points||0,event_awards:r.event_awards||[],points_history:r.points_history||[],bonus_points_history:r.bonus_points_history||[],milestones:r.milestones||[],monthly_awards:r.monthly_awards||[],monthly_active_from:r.monthly_active_from||'',monthly_collection_id:r.monthly_collection_id||null,collections:r.collections||[]});}
  }catch(e){if(requestRef.current===requestId)setError(e.message);}
  finally{if(requestRef.current===requestId)setLoading(false)}
 }
 async function refreshChild(){if(childId)await loadChild(childId)}
 async function update(id,status){try{await call('child_update_occurrence',{child_id:childId,occurrence_id:id,status});await refreshChild();setNotice(status==='completed'?'완료했어요!':status==='postponed'?'나중에 하기로 했어요.':'건너뛰기로 했어요.');}catch(e){setError(e.message);}}
 function openNoteEditor(n=null){setEditingNote(n);setSubject(n?.subject||'');setNoteTitle(n?.title||'');setContent(n?.content||'');setError('');setNoteModal(true)}
 function closeNoteEditor(){if(noteBusy)return;setNoteModal(false);setEditingNote(null);setSubject('');setNoteTitle('');setContent('')}
 async function saveNote(e){e.preventDefault();const sentenceCount=(content.trim().match(/[.!?。！？]+/g)||[]).length;if(sentenceCount<3){setError('배움노트는 줄 수가 아니라 문장 수를 기준으로 세 문장 이상 작성해 주세요.');return}setNoteBusy(true);setError('');setNotice('');try{await call(editingNote?'child_update_note':'child_create_note',{child_id:childId,note_id:editingNote?.id,subject,title:noteTitle,content,record_date:editingNote?.record_date||date});setNoteModal(false);setEditingNote(null);setSubject('');setNoteTitle('');setContent('');await refreshChild()}catch(e){setError(e.message)}finally{setNoteBusy(false)}}
 async function deleteNote(n){if(!window.confirm('이 배움노트를 삭제할까요? 삭제한 노트는 복구할 수 없어요.'))return;setError('');setNotice('');try{await call('child_delete_note',{child_id:childId,note_id:n.id});await refreshChild()}catch(e){setError(e.message)}}
 const todayItems=weekItems.filter(item=>item.scheduled_date===date);
 const todayCompleted=todayItems.filter(item=>item.status==='completed').length;
 const todayTotal=todayItems.length;
 const progressPercent=todayTotal?Math.round(todayCompleted/todayTotal*100):0;
 const statusLabel={scheduled:'예정',postponed:'연기',completed:'완료',skipped:'건너뜀',cancelled:'취소'};
 const activityName=item=>{const schedule=Array.isArray(item.schedule)?item.schedule[0]:item.schedule;return schedule?.activity_name?.trim()||schedule?.subject?.trim()||'할 일'};
 const displayStatus=item=>item.status==='scheduled'&&item.scheduled_date<date?'postponed':item.status;
 const activeItems=items.filter(item=>item.status!=='completed'&&item.status!=='skipped'&&item.status!=='cancelled');
 const completedItems=items.filter(item=>item.status==='completed'&&item.scheduled_date===date);
 const visibleItemsCount=activeItems.length+completedItems.length;
 const dateLabel=new Date(date+'T00:00:00').toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long'});
 const pointCollections=useMemo(()=>{
  const all=rewardInfo.milestones||[];
  return (rewardInfo.collections||[]).filter(collection=>collection.collection_type==='point'&&collection.is_active).map(collection=>{
   const collectionMilestones=all.filter(item=>item.collection_id===collection.id);
   const firstOrder=(Number(collection.sort_order)-1)*10+1;
   const slots=Array.from({length:10},(_,index)=>{
    const order=firstOrder+index;
    const item=collectionMilestones.find(row=>Number(row.sort_order)===order);
    if(item&&!item.is_active)return {kind:'hidden',order};
    if(item)return {kind:'milestone',order,item};
    return {kind:'upcoming',order};
   }).filter(slot=>slot.kind!=='hidden');
   return {id:collection.id,name:collection.name,items:slots,unlockedCount:slots.filter(slot=>slot.item?.is_unlocked).length};
  }).filter(collection=>collection.unlockedCount>0);
 },[rewardInfo.milestones,rewardInfo.collections]);
 const monthlyCollections=useMemo(()=>{
  const collections=(rewardInfo.collections||[]).filter(item=>item.collection_type==='monthly'&&item.is_active);
  const awards=rewardInfo.monthly_awards||[];
  return collections.map(collection=>{
   const collectionAwards=awards.filter(item=>item.collection_id===collection.id);
   if(!collectionAwards.length)return null;
   const awardMap=new Map(collectionAwards.map(item=>[String(item.reward_month).slice(0,7),item]));
   const awardMonths=[...awardMap.keys()].sort();
   const configuredStart=rewardInfo.monthly_collection_id===collection.id&&rewardInfo.monthly_active_from?String(rewardInfo.monthly_active_from).slice(0,7):'';
   const startMonth=[configuredStart,awardMonths[0]||''].filter(Boolean).sort()[0];
   if(!startMonth)return null;
   const startYear=Number(startMonth.slice(0,4));
   const endYear=Number(date.slice(0,4));
   const years=[];
   for(let year=startYear;year<=endYear;year++){
    const firstMonth=year===startYear?Number(startMonth.slice(5,7)):1;
    const months=Array.from({length:13-firstMonth},(_,i)=>{
     const month=firstMonth+i,key=year+'-'+pad(month);
     return {key,month,award:awardMap.get(key)||null};
    });
    years.push({year,months,unlockedCount:months.filter(item=>item.award).length});
   }
   return {id:collection.id,name:collection.name,years,unlockedCount:collectionAwards.length};
  }).filter(Boolean);
 },[rewardInfo.monthly_awards,rewardInfo.monthly_active_from,rewardInfo.monthly_collection_id,rewardInfo.collections,date]);
 const eventCollections=useMemo(()=>{
  const awards=rewardInfo.event_awards||[];
  return (rewardInfo.collections||[]).filter(collection=>collection.collection_type==='event'&&collection.is_active).map(collection=>({
   id:collection.id,name:collection.name,items:awards.filter(item=>item.collection_id===collection.id).map(item=>({id:'event-'+item.id,type:'event',name:item.reward_name,description:item.reward_description||'',image:item.reward_image_path,acquiredAt:item.awarded_at||''}))
  })).filter(collection=>collection.items.length>0);
 },[rewardInfo.event_awards,rewardInfo.collections]);
 return <main className="child-page">
  <header className="child-brand"><div className="child-brand-title"><p className="child-brand-subtitle">조금씩, 꾸준히</p><h1>내가 만드는 하루 <span aria-hidden="true">✨</span></h1></div></header>
  {!children.length?<section className="child-card"><p>아이 정보를 불러오지 못했습니다.</p></section>:<>
   <nav className="child-tabs child-tabs-children" aria-label="아이 선택">{children.map(c=><button type="button" key={c.id} className={childId===c.id?'active':''} aria-pressed={childId===c.id} onClick={()=>loadChild(c.id)}>{c.display_name}</button>)}</nav>
   <div className="child-navigation">
    <nav className="child-tabs child-tabs-sections" aria-label="학습 화면 선택">
     {[['today','오늘'],['week','일주일'],['notes','배움노트']].map(([v,label])=><button type="button" key={v} className={tab===v?'active':''} aria-pressed={tab===v} onClick={()=>setTab(v)}>{label}</button>)}
    </nav>
    <button type="button" className={'child-collection-button'+(tab==='collection'?' active':'')} aria-pressed={tab==='collection'} onClick={()=>setTab('collection')}><span>컬렉션</span></button>
   </div>
   {error&&<p className="error">{error}</p>}{notice&&<p className="success">{notice}</p>}
   {loading?<section className="child-card"><p className="empty">불러오는 중이에요…</p></section>:<>
    {tab==='today'&&(
      <section className="child-card">
        <div className="child-section-title">
          <h2>오늘 할 일</h2>
          <div className="child-section-meta"><span className="today-date">{dateLabel}</span><span>{visibleItemsCount}개</span></div>
        </div>
        <div className="child-progress" aria-label={todayTotal?'오늘 일정 '+todayTotal+'개 중 '+todayCompleted+'개 완료, '+progressPercent+'% 달성':'오늘 예정된 일정이 없습니다'}>
          <div className="child-progress-heading"><b>오늘의 달성도</b><strong>{todayTotal?todayCompleted+' / '+todayTotal:'일정 없음'}</strong></div>
          <div className="child-progress-track"><div className="child-progress-fill" style={{width:progressPercent+'%'}}></div><span className={'child-progress-mascot '+(todayTotal>0&&todayCompleted===todayTotal?'celebrated':'')} style={{left:progressPercent+'%'}} aria-hidden="true">{todayTotal===0||todayCompleted===0?'🥚':todayCompleted===todayTotal?'🐥':'🐣'}</span></div>
          <div className="child-progress-caption">{!todayTotal?'오늘은 예정된 일정이 없어요!':todayCompleted===0?'오늘의 첫 일정을 시작해 볼까요?':todayCompleted===todayTotal?'와! 오늘 할 일을 모두 해냈어요!':'좋아요! 하나씩 해내고 있어요. 앞으로 '+(todayTotal-todayCompleted)+'개 남았어요.'}</div>
        </div>
        <div className="child-task-grid">
        {activeItems.length===0&&completedItems.length===0&&<p className="empty">오늘은 할 일이 없어요!</p>}
        {activeItems.length===0&&completedItems.length>0&&<p className="empty">오늘 할 일을 모두 마쳤어요! 아래에서 완료한 일정을 확인해 보세요.</p>}
        {activeItems.map(item=>(
          <article className="child-task" key={item.id}>
            <div className="child-task-date">{item.scheduled_date===date?'오늘':item.scheduled_date} · {item.scheduled_time?.slice(0,5)||'시간 미정'}</div>
            <span className={'child-task-status status-'+displayStatus(item)}>{statusLabel[displayStatus(item)]||'예정'}</span>
            <h3>{activityName(item)}</h3>
            {item.scheduled_content&&<p>{item.scheduled_content}</p>}
            <div className="child-task-actions">
              <button className="primary" onClick={()=>update(item.id,'completed')}>완료했어요</button>
              <button className="quiet" onClick={()=>update(item.id,'postponed')}>나중에 할게요</button>
              <button className="text-button" onClick={()=>update(item.id,'skipped')}>건너뛸게요</button>
            </div>
          </article>
        ))}
        {completedItems.length>0&&(
          <section className="child-completed-section">
            <h3>완료했어요!</h3>
            <div className="child-completed-list">
              {completedItems.map(item=>(
                <article className="child-completed-item" key={item.id}>
                  <div><b>{activityName(item)}</b><small>{item.scheduled_date===date?'오늘':item.scheduled_date} · {item.scheduled_time?.slice(0,5)||'시간 미정'}</small></div>
                  <span className="child-task-status status-completed">완료</span>
                </article>
              ))}
            </div>
          </section>
        )}
        </div>
      </section>
    )}
    {tab==='week'&&<section className="child-card"><div className="child-section-title"><h2>일주일 일정</h2><span>{weekStart} ~ {weekEnd}</span></div>{weekItems.length===0?<p className="empty">이번 주에는 등록된 일정이 없어요.</p>:<div className="child-week-days">{Object.entries(weekItems.reduce((g,it)=>{(g[it.scheduled_date]??=[]).push(it);return g},{})).map(([day,items])=>{const past=day<date;const heading=new Date(day+'T00:00:00').toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'long'});const list=<div className="child-week-list">{items.map(it=><article className="child-week-item" key={it.id}><div className="child-week-date"><b>{it.scheduled_time?.slice(0,5)||'시간 미정'}</b></div><div className="child-week-main"><b>{activityName(it)}</b>{it.scheduled_content&&<small>{it.scheduled_content}</small>}</div><span className={'child-status status-'+it.status}>{statusLabel[it.status]||'예정'}</span></article>)}</div>;return past?<details className="child-week-day child-week-day-past" key={day}><summary><h3>{heading}</h3><span>{items.length}개 일정 · 펼쳐보기</span></summary>{list}</details>:<section className="child-week-day" key={day}><h3>{heading}</h3>{list}</section>})}</div>}</section>}
    {tab==='notes'&&<section className="child-card"><div className="child-section-title"><h2>배움노트</h2><button type="button" className="primary note-add-button" onClick={()=>openNoteEditor()}>+ 배움노트 작성</button></div><div className="child-notes-list">{notes.length===0?<p className="empty">이번 주에 작성한 배움노트가 아직 없어요.</p>:notes.map(n=><article className="child-note" key={n.id}><div className="child-note-meta"><span>{n.record_date}</span><span>{new Date(n.created_at).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span></div><b>{n.title||'배움노트'}</b><p>{n.content}</p><div className="child-note-actions"><span className="child-note-subject-tag">{n.subject}</span><button type="button" className="text-button" onClick={()=>openNoteEditor(n)}>수정</button><button type="button" className="text-button danger-text" onClick={()=>deleteNote(n)}>삭제</button></div></article>)}</div></section>}{tab==='collection'&&<section className="child-card child-rewards-card">
      <div className="child-section-title"><div><h2>나의 컬렉션</h2><small>차곡차곡 모은 포인트와 특별한 보상을 확인해요.</small></div></div>
      <div className="child-points-hero"><span>누적 포인트</span><strong>{rewardInfo.total_points.toLocaleString('ko-KR')}<small> P</small></strong><p>포인트는 사용하지 않고 계속 모을 수 있어요.</p></div>
      {pointCollections.map(collection=><section className="reward-collection-section reward-themed-collection" key={collection.id}>
       <div className="reward-collection-heading"><div><h3>{collection.name}</h3><small>포인트를 모아 10개의 배지를 완성해요.</small></div>{collection.unlockedCount===10?<span className="reward-collection-complete">컬렉션 완성!</span>:<strong>{collection.unlockedCount} / 10</strong>}</div>
       {collection.unlockedCount===10&&<p className="reward-collection-complete-note">10개의 배지를 모두 모았어요! 완성 기념 특별 배지는 부모님이 직접 선물해 주세요.</p>}
       <div className="reward-collection-grid">{collection.items.map(slot=>{
        if(slot.kind==='upcoming')return <div className="reward-collection-tile reward-collection-locked" key={slot.order}><img src="/reward-locked.svg" alt="미획득 보상"/><small>{slot.order}번째 보상</small></div>;
        const item=slot.item;
        if(!item.is_unlocked)return <div className="reward-collection-tile reward-collection-locked" key={item.id}><img src="/reward-locked.svg" alt="미획득 보상"/><small>{Number(item.points_required).toLocaleString('ko-KR')}점 달성 시 해금</small></div>;
        return <button type="button" className="reward-collection-tile reward-collection-unlocked" key={item.id} onClick={()=>setSelectedBadge({type:'point',name:item.reward_name,image:item.reward_image_path,points:item.points_required})}>
         {item.reward_image_path?<img src={supabase.storage.from('reward-assets').getPublicUrl(item.reward_image_path).data.publicUrl} alt={item.reward_name}/>:<span className="reward-image-placeholder">이미지 미등록</span>}
         <small>{Number(item.points_required).toLocaleString('ko-KR')}점 달성</small><b>{item.reward_name}</b>
        </button>;
       })}</div>
      </section>)}
      {monthlyCollections.map(collection=><section className="reward-collection-section reward-themed-collection" key={collection.id}>
       <div className="reward-collection-heading"><div><h3>{collection.name}</h3><small>매달 새로운 보상을 모아보세요.</small></div><strong>{collection.unlockedCount}개 획득</strong></div>
       {collection.years.map(yearGroup=><div className="reward-year-collection" key={yearGroup.year}>
        <div className="reward-collection-heading"><div><b>{yearGroup.year}년</b></div><strong>{yearGroup.unlockedCount} / {yearGroup.months.length}</strong></div>
        <div className="reward-collection-grid reward-month-grid">{yearGroup.months.map(entry=>entry.award?<button type="button" className="reward-collection-tile reward-collection-unlocked" key={entry.key} onClick={()=>setSelectedBadge({type:'monthly',name:entry.award.reward_name,description:entry.award.reward_description||'',image:entry.award.reward_image_path})}>
         {entry.award.reward_image_path?<img src={supabase.storage.from('reward-assets').getPublicUrl(entry.award.reward_image_path).data.publicUrl} alt={entry.award.reward_name}/>:<span className="reward-image-placeholder">이미지 미등록</span>}
         <small>{entry.month}월 획득</small><b>{entry.award.reward_name}</b>
        </button>:<div className="reward-collection-tile reward-collection-locked" key={entry.key}><img src="/reward-locked.svg" alt="미획득 월간 보상"/><small>{entry.month}월</small></div>)}</div>
       </div>)}
      </section>)}
      {eventCollections.map(collection=><section className="reward-collection-section reward-themed-collection" key={collection.id}>
       <div className="reward-collection-heading"><div><h3>{collection.name}</h3><small>특별한 순간에 받은 보상을 모아요.</small></div><strong>{collection.items.length}개 획득</strong></div>
       <div className="reward-collection-grid">{collection.items.map(item=><button type="button" className="reward-collection-tile reward-collection-unlocked" key={item.id} onClick={()=>setSelectedBadge(item)}>
        {item.image?<img src={supabase.storage.from('reward-assets').getPublicUrl(item.image).data.publicUrl} alt={item.name}/>:<span className="reward-image-placeholder">이미지 미등록</span>}
        <b>{item.name}</b>{item.description&&<small>{item.description}</small>}
       </button>)}</div>
      </section>)}
      <div className="reward-collection-section"><h3>포인트 적립 내역 <span>최근 3개월</span></h3>
        {rewardInfo.points_history.length===0&&rewardInfo.bonus_points_history.length===0?<p className="empty">아직 포인트 적립 내역이 없어요.</p>:<div className="reward-history-list">{[...rewardInfo.points_history.map(row=>({...row,kind:'daily',date:row.reward_date})),...rewardInfo.bonus_points_history.map(row=>({...row,kind:'bonus',date:row.created_at?.slice(0,10)||''}))].sort((a,b)=>(b.created_at||b.date||'').localeCompare(a.created_at||a.date||'')).map(row=><div className="reward-history-row" key={row.kind+'-'+row.id}><div><b>{row.date}</b><small>{row.kind==='bonus'?row.reason:'완료 '+row.completed_count+'/'+row.total_count+' · 이행률 '+Number(row.completion_rate).toFixed(0)+'%'}</small></div><strong>+{row.points} P</strong></div>)}</div>}
      </div>
    </section>}
   </>}
   {selectedBadge&&<div className="reward-modal-backdrop reward-badge-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedBadge(null)}}><section className="reward-modal reward-badge-modal" role="dialog" aria-modal="true" aria-label="획득한 배지"><div className="reward-modal-heading"><h2>{selectedBadge.type==='point'?'누적 포인트 보상':'획득한 배지'}</h2><button type="button" className="quiet" onClick={()=>setSelectedBadge(null)}>닫기</button></div>{selectedBadge.image?<img className="reward-badge-large-image" src={supabase.storage.from('reward-assets').getPublicUrl(selectedBadge.image).data.publicUrl} alt={selectedBadge.name?.replace(/\/n/g,'\n')}/>:<span className="reward-badge-large-placeholder">이미지 미등록</span>}{selectedBadge.type==='point'?<div className="reward-badge-modal-copy"><b>{selectedBadge.points.toLocaleString('ko-KR')}점 달성</b><strong className="reward-text-lines">{selectedBadge.name?.replace(/\/n/g,'\n')}</strong></div>:<div className="reward-badge-modal-copy"><strong className="reward-text-lines">{selectedBadge.name?.replace(/\/n/g,'\n')}</strong>{selectedBadge.description&&<p className="reward-text-lines">{selectedBadge.description.replace(/\/n/g,'\n')}</p>}</div>}</section></div>}
   {noteModal&&<div className="child-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeNoteEditor()}}><section className="child-note-modal" role="dialog" aria-modal="true" aria-labelledby="note-modal-title"><div className="child-modal-heading"><h2 id="note-modal-title">{editingNote?'배움노트 수정':'배움노트 작성'}</h2><button type="button" className="quiet" onClick={closeNoteEditor}>닫기</button></div><form className="child-note-form" onSubmit={saveNote}><label>과목<select value={subject} onChange={e=>setSubject(e.target.value)} required><option value="">과목을 선택해 주세요</option>{SUBJECTS.map(value=><option key={value} value={value}>{value}</option>)}</select></label><label>제목 <small>선택</small><input value={noteTitle} onChange={e=>setNoteTitle(e.target.value)} placeholder="오늘 배운 내용"/></label><label>오늘 배운 내용을 세 문장 이상 써 보세요.<small>줄 수가 아니라 문장 수를 기준으로 해요. 문장 끝에 마침표나 물음표를 붙여 주세요.</small><textarea rows="6" value={content} onChange={e=>setContent(e.target.value)} required placeholder={"오늘 무엇을 배웠나요?\n새롭게 알게 된 점은 무엇인가요?\n더 궁금한 점은 무엇인가요?"}/></label>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={closeNoteEditor}>취소</button><button className="primary" disabled={noteBusy}>{noteBusy?'저장 중…':editingNote?'수정하기':'저장하기'}</button></div></form></section></div>}
  </>}
 </main>;
}


function RewardsAdmin({children,userId}){
  const [events,setEvents]=useState([]),[wallets,setWallets]=useState([]),[awards,setAwards]=useState([]),[history,setHistory]=useState([]),[bonusHistory,setBonusHistory]=useState([]),[milestones,setMilestones]=useState([]),[monthlySetting,setMonthlySetting]=useState(null),[monthlyAwards,setMonthlyAwards]=useState([]),[collections,setCollections]=useState([]);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [modalOpen,setModalOpen]=useState(false),[editingEvent,setEditingEvent]=useState(null),[imageFile,setImageFile]=useState(null),[imagePreview,setImagePreview]=useState(''),[removeExistingImage,setRemoveExistingImage]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(false),[historyChild,setHistoryChild]=useState(null),[bonusModal,setBonusModal]=useState(false),[bonusForm,setBonusForm]=useState({child_id:'SB',points:'5',reason:''}),[milestoneModal,setMilestoneModal]=useState(false),[editingMilestone,setEditingMilestone]=useState(null),[showAllMilestones,setShowAllMilestones]=useState(false),[monthlyModal,setMonthlyModal]=useState(false),[deleteTarget,setDeleteTarget]=useState(null),[collectionModal,setCollectionModal]=useState(false),[editingCollection,setEditingCollection]=useState(null),[collectionForm,setCollectionForm]=useState({collection_type:'monthly',name:''}),[selectedCollection,setSelectedCollection]=useState(null);
  const [milestoneForm,setMilestoneForm]=useState({points_required:'',reward_name:''}),[monthlyForm,setMonthlyForm]=useState({reward_name:'꾸준한 실천상',reward_description:'',threshold:'70',active_from:today().slice(0,7),collection_id:''});
  const [rewardImageFile,setRewardImageFile]=useState(null),[rewardImagePreview,setRewardImagePreview]=useState(''),[removeRewardImage,setRemoveRewardImage]=useState(false);
  const [form,setForm]=useState(()=>({title:'',description:'',child_scope:['SB','SJ'],condition_type:'learning_notes',condition_value:'5',subject:'',reward_name:'',reward_description:'',grant_mode:'auto'}));
  
  async function load(){
    setLoading(true);setError('');
    const [e,w,a,h,b,m,ms,ma,co]=await Promise.all([
      supabase.from('reward_events').select('*').order('created_at',{ascending:false}),
      supabase.from('reward_wallets').select('child_id,total_points'),
      supabase.from('reward_event_awards').select('id,child_id,event_id,awarded_at,reward_name,reward_emoji,reward_image_path'),
      supabase.from('daily_reward_awards').select('id,child_id,reward_date,completion_rate,completed_count,total_count,points').order('reward_date',{ascending:true}),
      supabase.from('bonus_point_awards').select('id,child_id,points,reason,created_at').order('created_at',{ascending:false}),
      supabase.from('reward_milestones').select('*').order('points_required'),
      supabase.from('monthly_reward_settings').select('*').eq('user_id',userId).maybeSingle(),
      supabase.from('monthly_reward_awards').select('*').eq('user_id',userId).order('reward_month',{ascending:false}),
      supabase.from('reward_collections').select('*').eq('user_id',userId).order('collection_type').order('sort_order')
    ]);
    if(e.error||w.error||a.error||h.error||b.error||m.error||ms.error||ma.error||co.error)setError('보상 정보를 불러오지 못했습니다. 데이터베이스 권한을 확인해 주세요.');
    else{setEvents(e.data||[]);setWallets(w.data||[]);setAwards(a.data||[]);setHistory(h.data||[]);setBonusHistory(b.data||[]);setMilestones(m.data||[]);setMonthlySetting(ms.data||null);setMonthlyAwards(ma.data||[]);setCollections(co.data||[]);setMonthlyForm({reward_name:ms.data?.reward_name||'꾸준한 실천상',reward_description:ms.data?.reward_description||'',threshold:String(ms.data?.threshold??70),active_from:(ms.data?.active_from||today()).slice(0,7),collection_id:ms.data?.collection_id||co.data?.find(x=>x.collection_type==='monthly'&&x.is_active)?.id||''})}
    setLoading(false);
  }
  useEffect(()=>{load()},[]);
  function openCollectionBadges(collection){setSelectedCollection(collection)}
  function openBonusModal(){setBonusForm({child_id:children[0]?.id||'SB',points:'5',reason:''});setError('');setNotice('');setBonusModal(true)}
  async function grantBonusPoints(e){
    e.preventDefault();const points=Number(bonusForm.points);const reason=bonusForm.reason.trim();
    if(!Number.isInteger(points)||points<1||points>100){setError('추가 포인트는 1~100점 사이로 입력해 주세요.');return}
    if(!reason){setError('추가 포인트를 지급하는 이유를 입력해 주세요.');return}
    setSaving(true);setError('');setNotice('');
    try{
      const {data,error:invokeError}=await supabase.functions.invoke('kids-device-api',{body:{action:'grant_bonus_points',child_id:bonusForm.child_id,points,reason}});
      if(invokeError)throw invokeError;
      if(data?.error)throw new Error(data.error);
      setBonusModal(false);setNotice((children.find(child=>child.id===bonusForm.child_id)?.display_name||bonusForm.child_id)+'에게 추가 포인트 '+points+'점을 지급했습니다.');
      await load();
    }catch(err){console.error(err);setError(err.message||'추가 포인트를 지급하지 못했습니다.')}
    finally{setSaving(false)}
  }
  function openCreateCollection(type='monthly'){
    setEditingCollection(null);
    setCollectionForm({collection_type:type,name:type==='point'?'누적 포인트 컬렉션 '+(collections.filter(x=>x.collection_type==='point').length+1):type==='monthly'?'새 월간 컬렉션':'새 이벤트 컬렉션'});
    setError('');setNotice('');setCollectionModal(true);
  }
  function openEditCollection(collection){
    setEditingCollection(collection);setCollectionForm({collection_type:collection.collection_type,name:collection.name});
    setError('');setNotice('');setCollectionModal(true);
  }
  async function saveCollection(e){
    e.preventDefault();const name=collectionForm.name.trim();if(!name){setError('컬렉션 이름을 입력해 주세요.');return}
    setSaving(true);setError('');setNotice('');
    try{
      let result;
      if(editingCollection){
        result=await supabase.from('reward_collections').update({name,updated_at:new Date().toISOString()}).eq('id',editingCollection.id).eq('user_id',userId).select('id,name').single();
      }else{
        const type=collectionForm.collection_type;
        const nextOrder=Math.max(0,...collections.filter(x=>x.collection_type===type).map(x=>Number(x.sort_order)||0))+1;
        result=await supabase.from('reward_collections').insert({user_id:userId,collection_type:type,name,is_active:true,sort_order:nextOrder}).select('id,name').single();
      }
      if(result.error)throw result.error;
      if(!result.data?.id)throw new Error('저장된 컬렉션을 확인할 수 없습니다.');
      setCollectionModal(false);setEditingCollection(null);setNotice(editingCollection?'컬렉션 이름을 수정했습니다.':'컬렉션을 생성했습니다.');await load();
    }catch(err){console.error(err);setError('컬렉션을 저장하지 못했습니다. 이름과 권한을 확인해 주세요.')}
    finally{setSaving(false)}
  }
  async function toggleCollection(collection){
    const {error:toggleError}=await supabase.from('reward_collections').update({is_active:!collection.is_active,updated_at:new Date().toISOString()}).eq('id',collection.id).eq('user_id',userId);
    if(toggleError)setError('컬렉션 사용 여부를 변경하지 못했습니다.');else{setNotice(collection.is_active?'컬렉션을 아이 화면에서 숨겼습니다.':'컬렉션을 다시 공개했습니다.');await load()}
  }
  function setField(key,value){setForm(old=>({...old,[key]:value}))}
  function toggleChild(id){setForm(old=>({...old,child_scope:old.child_scope.includes(id)?old.child_scope.filter(x=>x!==id):[...old.child_scope,id]}))}
  function resetEventForm(){setForm({title:'',description:'',child_scope:['SB','SJ'],condition_type:'learning_notes',condition_value:'5',subject:'',reward_name:'',reward_description:'',grant_mode:'auto',collection_id:collections.find(x=>x.collection_type==='event'&&x.is_active)?.id||''});setEditingEvent(null);setImageFile(null);setImagePreview('');setRemoveExistingImage(false)}
  function openCreate(){resetEventForm();setError('');setNotice('');setModalOpen(true)}
  function openEdit(event){setEditingEvent(event);setForm({title:event.reward_name||event.title||'',description:'',child_scope:['SB','SJ'],condition_type:event.condition_type||'manual',condition_value:String(event.condition_value||1),subject:event.subject||'',reward_name:event.reward_name||event.title||'',reward_description:event.reward_description||event.description||'',grant_mode:event.grant_mode||'auto',collection_id:event.collection_id||''});setImageFile(null);setImagePreview(event.reward_image_path?imageUrl(event.reward_image_path):'');setRemoveExistingImage(false);setError('');setNotice('');setModalOpen(true)}
  function closeEventModal(){if(saving)return;setModalOpen(false);resetEventForm()}
  function selectImage(file){
    if(!file){setImageFile(null);setImagePreview('');return}
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)){setError('PNG, JPG, WEBP 이미지 파일만 업로드할 수 있습니다.');return}
    if(file.size>2*1024*1024){setError('이미지는 2MB 이하로 선택해 주세요.');return}
    setError('');setImageFile(file);setImagePreview(URL.createObjectURL(file));setRemoveExistingImage(false);
  }
  async function submit(e){
    e.preventDefault();
    setSaving(true);setError('');setNotice('');
    let uploadedPath=null;
    let eventSaved=false;
    try{
      if(imageFile){
        const ext=imageFile.type==='image/jpeg'?'jpg':imageFile.type.split('/')[1];
        uploadedPath=userId+'/'+crypto.randomUUID()+'.'+ext;
        const {error:uploadError}=await supabase.storage.from('reward-assets').upload(uploadedPath,imageFile,{contentType:imageFile.type,upsert:false});
        if(uploadError)throw uploadError;
      }
      const grantMode=form.condition_type==='manual'?'manual':form.grant_mode;
      const rewardName=form.reward_name.trim();const rewardDescription=form.reward_description.trim()||null;if(!form.collection_id)throw new Error('먼저 이벤트 컬렉션을 생성하고 선택해 주세요.');const payload={user_id:userId,title:rewardName,description:null,child_scope:['SB','SJ'],condition_type:form.condition_type,condition_value:Math.max(1,Number(form.condition_value)||1),subject:form.subject||null,reward_name:rewardName,reward_emoji:'🏅',reward_image_path:uploadedPath||(removeExistingImage?null:editingEvent?.reward_image_path)||null,reward_description:rewardDescription,grant_mode:grantMode,collection_id:form.collection_id};
      const result=editingEvent
        ? await supabase.from('reward_events').update(payload).eq('id',editingEvent.id).eq('user_id',userId)
        : await supabase.from('reward_events').insert(payload);
      if(result.error)throw result.error;
      eventSaved=true;
      let successMessage=editingEvent?'이벤트 내용을 수정했습니다.':'이벤트 보상을 등록했습니다.';
      if(editingEvent){
        const {error:awardSyncError}=await supabase.from('reward_event_awards').update({
          reward_name:rewardName,
          reward_image_path:payload.reward_image_path,
          reward_description:rewardDescription,
          collection_id:payload.collection_id
        }).eq('event_id',editingEvent.id).eq('user_id',userId);
        if(awardSyncError){
          console.error('이미 지급된 이벤트 배지 동기화 실패:',awardSyncError);
          successMessage='이벤트는 수정했지만 이미 지급된 배지 정보 갱신은 실패했습니다. 다시 저장해 주세요.';
        }else{
          successMessage='이벤트와 이미 지급된 배지 정보를 수정했습니다.';
        }
      }
      setNotice(successMessage);
      setModalOpen(false);resetEventForm();await load();
    }catch(err){
      if(uploadedPath&&!eventSaved)await supabase.storage.from('reward-assets').remove([uploadedPath]);
      console.error(err);setError(editingEvent?'이벤트를 수정하지 못했습니다. 입력 내용과 권한을 확인해 주세요.':'이벤트를 등록하지 못했습니다. 이미지 형식과 입력 내용, 권한을 확인해 주세요.');
    }finally{setSaving(false)}
  }
  async function toggleEvent(event){
    const {error:updateError}=await supabase.from('reward_events').update({is_active:!event.is_active}).eq('id',event.id).eq('user_id',userId);
    if(updateError)setError('이벤트 상태를 변경하지 못했습니다.');else await load();
  }
  async function openDeleteEvent(event){
    setError('');setNotice('');
    setSaving(true);
    const {count,error:countError}=await supabase.from('reward_event_awards').select('id',{count:'exact',head:true}).eq('event_id',event.id).eq('user_id',userId);
    setSaving(false);
    if(countError){setError('이벤트 지급 기록을 확인하지 못했습니다.');return}
    setDeleteTarget({event,count:count||0});
  }
  async function confirmDeleteEvent(deleteAwards){
    if(!deleteTarget)return;
    const {event,count}=deleteTarget;
    setSaving(true);setError('');setNotice('');
    if(deleteAwards&&count>0){
      const {error:awardDeleteError}=await supabase.from('reward_event_awards').delete().eq('event_id',event.id).eq('user_id',userId);
      if(awardDeleteError){setSaving(false);setError('지급 기록을 삭제하지 못해 이벤트도 삭제하지 않았습니다.');return}
    }
    const {error:deleteError}=await supabase.from('reward_events').delete().eq('id',event.id).eq('user_id',userId);
    setSaving(false);
    if(deleteError){
      if(deleteAwards&&count>0){setDeleteTarget({...deleteTarget,count:0});setError('지급 기록은 삭제했지만 이벤트 설정 삭제에 실패했습니다. 다시 시도해 주세요.')}
      else setError('이벤트 설정을 삭제하지 못했습니다.');
      return;
    }
    setDeleteTarget(null);
    setNotice(deleteAwards?'이벤트 설정과 지급 기록을 모두 삭제했습니다.':'이벤트 설정을 삭제하고 기존 지급 기록은 보존했습니다.');
    await load();
  }
  async function grant(event,childId){
    setError('');setNotice('');
    const {error:grantError}=await supabase.from('reward_event_awards').upsert({user_id:userId,child_id:childId,event_id:event.id,reward_name:event.reward_name,reward_emoji:event.reward_emoji,reward_image_path:event.reward_image_path,reward_description:event.reward_description,collection_id:event.collection_id},{onConflict:'event_id,child_id',ignoreDuplicates:true});
    if(grantError)setError('보상을 지급하지 못했습니다.');else{setNotice((children.find(c=>c.id===childId)?.display_name||childId)+'에게 '+event.reward_name+' 보상을 지급했습니다.');await load()}
  }
  function selectRewardImage(file){
    if(!file){setRewardImageFile(null);setRewardImagePreview('');return}
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)){setError('PNG, JPG, WEBP 이미지 파일만 업로드할 수 있습니다.');return}
    if(file.size>2*1024*1024){setError('이미지는 2MB 이하로 선택해 주세요.');return}
    setError('');setRewardImageFile(file);setRewardImagePreview(URL.createObjectURL(file));setRemoveRewardImage(false);
  }
  async function uploadRewardImage(){
    if(!rewardImageFile)return null;
    const ext=rewardImageFile.type==='image/jpeg'?'jpg':rewardImageFile.type.split('/')[1];
    const path=userId+'/rewards/'+crypto.randomUUID()+'.'+ext;
    const {error:uploadError}=await supabase.storage.from('reward-assets').upload(path,rewardImageFile,{contentType:rewardImageFile.type,upsert:false});
    if(uploadError)throw uploadError;
    return path;
  }
  function openMonthlyModal(){setMonthlyForm({reward_name:monthlySetting?.reward_name||'꾸준한 실천상',reward_description:monthlySetting?.reward_description||'',threshold:String(monthlySetting?.threshold??70),active_from:(monthlySetting?.active_from||today()).slice(0,7),collection_id:monthlySetting?.collection_id||collections.find(x=>x.collection_type==='monthly'&&x.is_active)?.id||''});setRewardImageFile(null);setRewardImagePreview(monthlySetting?.reward_image_path?imageUrl(monthlySetting.reward_image_path):'');setRemoveRewardImage(false);setError('');setMonthlyModal(true)}
  async function saveMonthlyReward(e){
    e.preventDefault();if(!rewardImageFile&&!rewardImagePreview){setError('보상 이미지를 등록해 주세요.');return}
    setSaving(true);setError('');setNotice('');let uploadedPath=null;
    try{
      uploadedPath=await uploadRewardImage();
      if(!monthlyForm.collection_id)throw new Error('먼저 월간 컬렉션을 생성하고 선택해 주세요.');const payload={user_id:userId,is_active:monthlySetting?.is_active??true,threshold:Math.min(100,Math.max(1,Number(monthlyForm.threshold)||70)),active_from:(monthlyForm.active_from||today().slice(0,7))+'-01',reward_name:monthlyForm.reward_name.trim(),reward_emoji:'',reward_image_path:uploadedPath||(removeRewardImage?null:monthlySetting?.reward_image_path)||null,reward_description:monthlyForm.reward_description.trim()||null,collection_id:monthlyForm.collection_id};
      const {error:saveError}=await supabase.from('monthly_reward_settings').upsert(payload,{onConflict:'user_id'});
      if(saveError)throw saveError;
      setNotice('월간 보상을 저장했습니다.');setMonthlyModal(false);setRewardImageFile(null);await load();
    }catch(err){if(uploadedPath)await supabase.storage.from('reward-assets').remove([uploadedPath]);console.error(err);setError('월간 보상을 저장하지 못했습니다. 이미지 파일과 입력 내용을 확인해 주세요.')}
    finally{setSaving(false)}
  }
  async function toggleMonthlyReward(){
    const nextActive=!(monthlySetting?.is_active??true);
    const payload={user_id:userId,is_active:nextActive,threshold:Number(monthlySetting?.threshold??monthlyForm.threshold)||70,active_from:monthlySetting?.active_from||monthlyForm.active_from||today(),reward_name:monthlyForm.reward_name.trim()||'꾸준한 실천상',reward_emoji:'',reward_image_path:monthlySetting?.reward_image_path||null,reward_description:monthlyForm.reward_description.trim()||null,collection_id:monthlySetting?.collection_id||monthlyForm.collection_id||null};
    const {error:saveError}=await supabase.from('monthly_reward_settings').upsert(payload,{onConflict:'user_id'});
    if(saveError)setError('월간 보상 상태를 변경하지 못했습니다.');else await load();
  }
  async function saveMilestone(e){
    e.preventDefault();if(!rewardImageFile&&!rewardImagePreview){setError('보상 이미지를 등록해 주세요.');return}
    setSaving(true);setError('');setNotice('');let uploadedPath=null;
    try{
      uploadedPath=await uploadRewardImage();
      const nextOrder=editingMilestone?Number(editingMilestone.sort_order):Math.max(0,...milestones.map(item=>Number(item.sort_order)||0))+1;
      const collectionOrder=Math.ceil(nextOrder/10);
      const pointCollection=editingMilestone?collections.find(item=>item.id===editingMilestone.collection_id):collections.find(item=>item.collection_type==='point'&&Number(item.sort_order)===collectionOrder);
      if(!pointCollection)throw new Error('다음 누적 포인트 컬렉션을 먼저 생성해 주세요.');
      const payload={user_id:userId,points_required:Number(milestoneForm.points_required),reward_name:milestoneForm.reward_name.trim(),reward_emoji:'',reward_image_path:uploadedPath||(removeRewardImage?null:editingMilestone?.reward_image_path)||null,sort_order:nextOrder,collection_id:pointCollection.id};
      const result=editingMilestone
        ? await supabase.from('reward_milestones').update(payload).eq('id',editingMilestone.id).eq('user_id',userId)
        : await supabase.from('reward_milestones').insert(payload);
      if(result.error)throw result.error;
      setNotice('누적 포인트 보상을 저장했습니다.');setMilestoneModal(false);setEditingMilestone(null);setRewardImageFile(null);await load();
    }catch(err){if(uploadedPath)await supabase.storage.from('reward-assets').remove([uploadedPath]);console.error(err);setError('누적 포인트 보상을 저장하지 못했습니다. 포인트 기준 중복과 이미지 파일을 확인해 주세요.')}
    finally{setSaving(false)}
  }
  function openMilestone(m=null){setEditingMilestone(m);setMilestoneForm(m?{points_required:String(m.points_required),reward_name:m.reward_name}:{points_required:'',reward_name:''});setRewardImageFile(null);setRewardImagePreview(m?.reward_image_path?imageUrl(m.reward_image_path):'');setRemoveRewardImage(false);setError('');setMilestoneModal(true)}
  async function toggleMilestone(item){const {error:e}=await supabase.from('reward_milestones').update({is_active:!item.is_active}).eq('id',item.id).eq('user_id',userId);if(e)setError('누적 포인트 보상 사용 여부를 변경하지 못했습니다.');else await load()}
  const conditionLabel={learning_notes:'배움노트 작성 개수',consecutive_days:'연속 실천 일수',manual:'특별 지급'};const grantModeLabel={auto:'자동 지급',manual:'수동 지급'};
  const awarded=(id,childId)=>awards.some(a=>a.event_id===id&&a.child_id===childId);
  const imageUrl=path=>path?supabase.storage.from('reward-assets').getPublicUrl(path).data.publicUrl:'';
  const milestoneHistory=useMemo(()=>{
    const result=[];
    for(const child of children){
      const rows=history.filter(row=>row.child_id===child.id).slice().sort((a,b)=>a.reward_date.localeCompare(b.reward_date));
      let points=0;const reached=new Set();
      for(const row of rows){
        const before=points;points+=Number(row.points)||0;
        for(const milestone of milestones){
          if(!milestone.is_active||reached.has(milestone.id))continue;
          if(before<Number(milestone.points_required)&&points>=Number(milestone.points_required)){
            reached.add(milestone.id);
            result.push({id:'milestone-'+child.id+'-'+milestone.id,child_id:child.id,date:row.reward_date,title:'누적 포인트 보상',name:milestone.reward_name,emoji:'',image:milestone.reward_image_path?imageUrl(milestone.reward_image_path):'',detail:milestone.points_required.toLocaleString('ko-KR')+' P 달성',value:'해금'});
          }
        }
      }
      const wallet=wallets.find(item=>item.child_id===child.id);
      for(const milestone of milestones){
        if(!milestone.is_active||reached.has(milestone.id)||Number(wallet?.total_points||0)<Number(milestone.points_required))continue;
        result.push({id:'milestone-'+child.id+'-'+milestone.id,child_id:child.id,date:'',title:'누적 포인트 보상',name:milestone.reward_name,emoji:'',image:milestone.reward_image_path?imageUrl(milestone.reward_image_path):'',detail:milestone.points_required.toLocaleString('ko-KR')+' P 달성',value:'해금'});
      }
    }
    return result;
  },[children,history,milestones,wallets]);
  const unifiedHistory=useMemo(()=>{
    const daily=history.map(row=>({id:'daily-'+row.id,child_id:row.child_id,date:row.reward_date,title:'일일 포인트 적립',name:'하루 실천 포인트',emoji:'⭐',detail:'완료 '+row.completed_count+'/'+row.total_count+' · 이행률 '+Number(row.completion_rate).toFixed(0)+'%',value:'+'+row.points+' P'}));
    const bonusItems=bonusHistory.map(row=>({id:'bonus-'+row.id,child_id:row.child_id,date:row.created_at?.slice(0,10)||'',title:'부모 추가 포인트',name:row.reason,emoji:'⭐',detail:'부모가 특별히 지급한 포인트',value:'+'+row.points+' P'}));
    const eventItems=awards.map(row=>{const event=events.find(item=>item.id===row.event_id);return {id:'event-'+row.id,child_id:row.child_id,date:row.awarded_at?.slice(0,10)||'',title:event?.grant_mode==='manual'?'수동 보상':'이벤트 보상',name:row.reward_name,emoji:row.reward_emoji||'🏅',image:row.reward_image_path?imageUrl(row.reward_image_path):'',detail:event?.title||'이벤트 설정 삭제됨 · 기록 보존',value:'지급'}});
    const monthly=monthlyAwards.map(row=>({id:'monthly-'+row.id,child_id:row.child_id,date:row.awarded_at?.slice(0,10)||row.reward_month,title:'월간 보상',name:row.reward_name,emoji:'',image:row.reward_image_path?imageUrl(row.reward_image_path):'',detail:row.reward_month.slice(0,7)+' · 이행률 '+Number(row.completion_rate).toFixed(0)+'%',value:'지급'}));
    return [...daily,...bonusItems,...eventItems,...monthly,...milestoneHistory].sort((a,b)=>(b.date||'0000-00-00').localeCompare(a.date||'0000-00-00'));
  },[history,bonusHistory,awards,events,monthlyAwards,milestoneHistory]);
  const selectedHistory=unifiedHistory.filter(row=>!historyChild||row.child_id===historyChild.id);
  return <section className="section rewards-admin-section">
    <div className="heading"><div><div className="eyebrow">REWARD STUDIO</div><h2>보상 관리</h2><p className="muted">누적 포인트·월간·이벤트 보상을 관리합니다.</p></div></div>
    <div className="reward-wallet-grid">{children.map(child=>{const wallet=wallets.find(w=>w.child_id===child.id);return <article className="reward-wallet-card" key={child.id}><span>{child.display_name}</span><strong className="reward-wallet-points">{(wallet?.total_points||0).toLocaleString('ko-KR')} P</strong><small>일일 + 추가 포인트 누적</small></article>})}</div><div className="reward-wallet-actions"><button type="button" className="quiet" onClick={openBonusModal}>+ 추가 포인트 지급</button><button type="button" className="quiet reward-history-open-button" onClick={()=>{setHistoryChild(null);setHistoryOpen(true)}}>지급 내역</button></div>
    <div className="reward-milestone-admin reward-collection-admin">
      <div className="reward-form-heading"><b>컬렉션 관리</b><small>컬렉션 이름과 아이용 화면 공개 여부를 관리합니다. 보상 지급 조건과는 별도로 작동합니다.</small></div>
      <div className="reward-collection-admin-group">
        <div className="reward-collection-admin-heading"><b>누적 포인트 컬렉션</b><button type="button" className="quiet" onClick={()=>openCreateCollection('point')}>+ 누적 컬렉션 생성</button></div>
        {collections.filter(item=>item.collection_type==='point').length===0?<p className="empty">등록된 누적 포인트 컬렉션이 없습니다.</p>:collections.filter(item=>item.collection_type==='point').map(item=><article className="reward-collection-admin-row" key={item.id}><div><button type="button" className="reward-collection-name-button" onClick={()=>openCollectionBadges(item)}>{item.name}</button><small>마일스톤 {milestones.filter(m=>m.collection_id===item.id).length} / 10개 · 배지 관리</small></div><span className={item.is_active?'reward-active':'reward-inactive'}>{item.is_active?'사용':'중지'}</span><div className="reward-event-admin-actions"><button type="button" className="text-button" onClick={()=>openEditCollection(item)}>이름 변경</button><button type="button" className="text-button" onClick={()=>toggleCollection(item)}>{item.is_active?'사용 중지':'다시 사용'}</button></div></article>)}
      </div>
      <div className="reward-collection-admin-group">
        <div className="reward-collection-admin-heading"><b>월간 컬렉션</b></div>
        {collections.filter(item=>item.collection_type==='monthly').length===0?<p className="empty">등록된 월간 컬렉션이 없습니다.</p>:collections.filter(item=>item.collection_type==='monthly').map(item=><article className="reward-collection-admin-row" key={item.id}><div><button type="button" className="reward-collection-name-button" onClick={()=>openCollectionBadges(item)}>{item.name}</button><small>배지 관리</small></div><span className={item.is_active?'reward-active':'reward-inactive'}>{item.is_active?'사용':'중지'}</span><div className="reward-event-admin-actions"><button type="button" className="text-button" onClick={()=>openEditCollection(item)}>이름 변경</button><button type="button" className="text-button" onClick={()=>toggleCollection(item)}>{item.is_active?'사용 중지':'다시 사용'}</button></div></article>)}
      </div>
      <div className="reward-collection-admin-group">
        <div className="reward-collection-admin-heading"><b>이벤트 컬렉션</b></div>
        {collections.filter(item=>item.collection_type==='event').length===0?<p className="empty">등록된 이벤트 컬렉션이 없습니다.</p>:collections.filter(item=>item.collection_type==='event').map(item=><article className="reward-collection-admin-row" key={item.id}><div><button type="button" className="reward-collection-name-button" onClick={()=>openCollectionBadges(item)}>{item.name}</button><small>배지 관리</small></div><span className={item.is_active?'reward-active':'reward-inactive'}>{item.is_active?'사용':'중지'}</span><div className="reward-event-admin-actions"><button type="button" className="text-button" onClick={()=>openEditCollection(item)}>이름 변경</button><button type="button" className="text-button" onClick={()=>toggleCollection(item)}>{item.is_active?'사용 중지':'다시 사용'}</button></div></article>)}
      </div>
      <button type="button" className="quiet reward-add-button" onClick={()=>openCreateCollection('monthly')}>+ 월간 / 이벤트 컬렉션 생성</button>
    </div>
    <div className="reward-milestone-admin">
      <div className="reward-form-heading"><b>누적 포인트 보상</b><small>포인트 기준에 도달하면 아이에게 자동으로 공개됩니다. 기준과 보상 이름을 추가·수정하거나 사용 중지할 수 있습니다.</small></div>
      <div className="reward-milestone-list">{(showAllMilestones?milestones:milestones.slice(0,5)).map(item=><article className="reward-milestone-row" key={item.id}><div className="reward-milestone-content"><strong>{item.points_required.toLocaleString('ko-KR')} P</strong><div className="reward-milestone-art">{item.reward_image_path?<img className="reward-milestone-image" src={imageUrl(item.reward_image_path)} alt="보상 이미지"/>:<span className="reward-image-placeholder">이미지 미등록</span>}<span>{item.reward_name}</span></div></div><span className={item.is_active?'reward-active':'reward-inactive'}>{item.is_active?'사용':'중지'}</span><div className="reward-event-admin-actions"><button type="button" className="text-button" onClick={()=>openMilestone(item)}>수정</button><button type="button" className="text-button" onClick={()=>toggleMilestone(item)}>{item.is_active?'사용 중지':'다시 사용'}</button></div></article>)}</div>
      {milestones.length>5&&<button type="button" className="text-button reward-milestone-toggle" onClick={()=>setShowAllMilestones(v=>!v)}>{showAllMilestones?"접기":"나머지 "+(milestones.length-5)+"개 더 보기"}</button>}
      <button type="button" className="quiet reward-add-button" onClick={()=>openMilestone()}>+ 누적 포인트 보상 추가</button>
    </div>
    <div className="reward-milestone-admin monthly-reward-admin">
      <div className="reward-form-heading"><b>월간 보상</b><small>매월 1일 지난달 이행률을 평가해 70% 이상이면 아이별로 자동 지급합니다. 통계 화면과 같은 집계 기준을 사용합니다.</small></div>
      <div className="reward-milestone-list">{monthlySetting?<article className="reward-milestone-row monthly-reward-row"><div>{monthlySetting.reward_image_path?<img className="reward-milestone-image" src={imageUrl(monthlySetting.reward_image_path)} alt="월간 보상 이미지"/>:<span className="reward-image-placeholder">이미지 미등록</span>}<span>{monthlySetting.reward_name||'월간 보상'}</span></div><span className={monthlySetting.is_active?'reward-active':'reward-inactive'}>{monthlySetting.is_active?'자동 지급 사용':'사용 중지'}</span><div className="reward-event-admin-actions"><button type="button" className="text-button" onClick={openMonthlyModal}>수정</button><button type="button" className="text-button" onClick={toggleMonthlyReward}>{monthlySetting.is_active?'사용 중지':'다시 사용'}</button></div></article>:<p className="empty">아직 월간 보상이 설정되지 않았습니다.</p>}</div>
      <button type="button" className="quiet reward-add-button" onClick={openMonthlyModal}>{monthlySetting?'+ 월간 보상 수정':'+ 월간 보상 추가'}</button>
    </div>
    <div className="reward-milestone-admin reward-single-event-admin"><div className="reward-form-heading"><b>이벤트 보상</b><small>새 이벤트를 등록하고 조건 달성 여부와 지급 상태를 관리합니다. 자동 조건은 배움노트 저장 시 확인되며, 연속 실천일수는 일정 완료 기록을 기준으로 확인됩니다.</small></div><div className="reward-milestone-list">
      {loading?<p className="empty">불러오는 중입니다…</p>:events.length===0?<p className="empty">아직 등록된 이벤트가 없습니다.</p>:events.map(event=><article className="reward-milestone-row reward-event-admin-row" key={event.id}>
        <div className="reward-event-admin-content"><div className="reward-event-admin-art">{event.reward_image_path?<img className="reward-milestone-image" src={imageUrl(event.reward_image_path)} alt="보상 이미지"/>:<span className="reward-image-placeholder">이미지 미등록</span>}<div><b className="reward-text-lines">{(event.reward_name||event.title)?.replace(/\/n/g,'\n')}</b>{event.reward_description&&<small className="reward-text-lines">{event.reward_description.replace(/\/n/g,'\n')}</small>}</div></div><div className="reward-event-admin-meta"><span>{conditionLabel[event.condition_type]}{event.condition_type==='learning_notes'?' '+event.condition_value+'개':event.condition_type==='consecutive_days'?' '+event.condition_value+'일':''}</span><span>{grantModeLabel[event.grant_mode]||'수동 지급'}</span></div></div>
        <span className={event.is_active?'reward-active':'reward-inactive'}>{event.is_active?'사용':'중지'}</span>
        <div className="reward-event-admin-actions"><div className="reward-event-grant-actions">{event.grant_mode==='manual'&&['SB','SJ'].map(id=><button type="button" className="quiet" key={id} disabled={awarded(event.id,id)} onClick={()=>grant(event,id)}>{children.find(c=>c.id===id)?.display_name||id}{awarded(event.id,id)?' 지급 완료':'에게 지급'}</button>)}</div><div className="reward-event-manage-actions"><button type="button" className="text-button" onClick={()=>openEdit(event)}>수정</button><button type="button" className="text-button" onClick={()=>toggleEvent(event)}>{event.is_active?'사용 중지':'다시 사용'}</button><button type="button" className="text-button" onClick={()=>openDeleteEvent(event)}>삭제</button></div></div>
      </article>)}</div><button type="button" className="quiet reward-add-button" onClick={openCreate}>+ 이벤트 보상 추가</button></div>
    {error&&<p className="error">{error}</p>}{notice&&<p className="success">{notice}</p>}
    {bonusModal&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setBonusModal(false)}}><section className="reward-modal reward-milestone-modal" role="dialog" aria-modal="true" aria-labelledby="bonus-modal-title"><div className="reward-modal-heading"><div><div className="eyebrow">BONUS POINTS</div><h2 id="bonus-modal-title">추가 포인트 지급</h2></div><button type="button" className="quiet" onClick={()=>setBonusModal(false)}>닫기</button></div><form className="reward-event-form" onSubmit={grantBonusPoints}><div className="form-grid"><label>아이<select value={bonusForm.child_id} onChange={e=>setBonusForm(v=>({...v,child_id:e.target.value}))} required>{children.map(child=><option key={child.id} value={child.id}>{child.display_name}</option>)}</select></label><label>지급 포인트<input type="number" min="1" max="100" step="1" value={bonusForm.points} onChange={e=>setBonusForm(v=>({...v,points:e.target.value}))} required/><small>1회 1~100점까지 지급할 수 있습니다.</small></label><label className="wide">지급 사유<textarea rows="3" maxLength="160" value={bonusForm.reason} onChange={e=>setBonusForm(v=>({...v,reason:e.target.value}))} placeholder="예: 집안일을 도와줘서 고마워!" required/><small>아이의 포인트 적립 내역에도 이 사유가 표시됩니다.</small></label></div>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={()=>setBonusModal(false)} disabled={saving}>취소</button><button className="primary" disabled={saving}>{saving?'지급 중…':'포인트 지급하기'}</button></div></form></section></div>}
    {historyOpen&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setHistoryOpen(false)}}><section className="reward-modal reward-history-modal" role="dialog" aria-modal="true" aria-labelledby="reward-history-title"><div className="reward-modal-heading"><div><div className="eyebrow">REWARD HISTORY</div><h2 id="reward-history-title">통합 지급 내역</h2><small>일일 포인트 · 추가 포인트 · 월간 보상 · 이벤트/수동 보상 · 누적 포인트 달성</small></div></div><div className="reward-history-filters"><button type="button" className={!historyChild?'active':''} onClick={()=>setHistoryChild(null)}>전체</button>{children.map(child=><button type="button" key={child.id} className={historyChild?.id===child.id?'active':''} onClick={()=>setHistoryChild(child)}>{child.display_name}</button>)}</div>{selectedHistory.length===0?<p className="empty">표시할 지급 내역이 없습니다.</p>:<div className="reward-history-list">{selectedHistory.map(row=><div className="reward-history-row" key={row.id}><div className="reward-history-item-main">{row.image?<img src={row.image} alt=""/>:<span className={row.emoji?'':'reward-image-placeholder'}>{row.emoji||'이미지 미등록'}</span>}<div><b>{row.name} · {row.title}</b><small>{row.date||'기록일 미확인'} · {children.find(ch=>ch.id===row.child_id)?.display_name||row.child_id} · {row.detail}</small></div></div><strong>{row.value}</strong></div>)}</div>}<div className="reward-history-close"><button type="button" className="quiet" onClick={()=>setHistoryOpen(false)}>닫기</button></div></section></div>}
    {collectionModal&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setCollectionModal(false)}}><section className="reward-modal reward-milestone-modal" role="dialog" aria-modal="true" aria-labelledby="collection-modal-title"><div className="reward-modal-heading"><div><div className="eyebrow">COLLECTION</div><h2 id="collection-modal-title">{editingCollection?'컬렉션 이름 변경':'컬렉션 생성'}</h2></div><button type="button" className="quiet" onClick={()=>setCollectionModal(false)}>닫기</button></div><form className="reward-event-form" onSubmit={saveCollection}><div className="form-grid">{!editingCollection&&collectionForm.collection_type!=='point'&&<label>컬렉션 종류<select value={collectionForm.collection_type} onChange={e=>setCollectionForm(v=>({...v,collection_type:e.target.value,name:e.target.value==='monthly'?'새 월간 컬렉션':'새 이벤트 컬렉션'}))}><option value="monthly">월간</option><option value="event">이벤트</option></select></label>}<label className="wide">컬렉션 이름<input value={collectionForm.name} onChange={e=>setCollectionForm(v=>({...v,name:e.target.value}))} maxLength="60" required placeholder="컬렉션 이름"/></label>{!editingCollection&&collectionForm.collection_type==='point'&&<p className="muted wide">다음 10개 보상에 사용할 누적 포인트 컬렉션이 생성됩니다. 보상은 마일스톤 순서에 따라 자동으로 이 컬렉션에 묶입니다.</p>}</div>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={()=>setCollectionModal(false)} disabled={saving}>취소</button><button className="primary" disabled={saving}>{saving?'저장 중…':'저장하기'}</button></div></form></section></div>}
    {selectedCollection&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedCollection(null)}}><section className="reward-modal reward-collection-badges-modal" role="dialog" aria-modal="true" aria-labelledby="collection-badges-title"><div className="reward-modal-heading"><div><div className="eyebrow">COLLECTION BADGES</div><h2 id="collection-badges-title">{selectedCollection.name}</h2></div><button type="button" className="quiet" onClick={()=>setSelectedCollection(null)}>닫기</button></div><div className="reward-collection-badge-admin-list">{selectedCollection.collection_type==='point'?milestones.filter(item=>item.collection_id===selectedCollection.id).map(item=><article key={item.id}><div className="reward-collection-badge-admin-main">{item.reward_image_path?<img src={imageUrl(item.reward_image_path)} alt=""/>:<span className="reward-image-placeholder">이미지 미등록</span>}<div><b>{item.reward_name}</b><small>{Number(item.points_required).toLocaleString('ko-KR')} P</small></div></div><button type="button" className="text-button" onClick={()=>{setSelectedCollection(null);openMilestone(item)}}>수정</button></article>):selectedCollection.collection_type==='monthly'?(monthlySetting?.collection_id===selectedCollection.id?<article><div className="reward-collection-badge-admin-main">{monthlySetting.reward_image_path?<img src={imageUrl(monthlySetting.reward_image_path)} alt=""/>:<span className="reward-image-placeholder">이미지 미등록</span>}<div><b>{monthlySetting.reward_name||'월간 보상'}</b><small>현재 등록된 월간 배지</small></div></div><button type="button" className="text-button" onClick={()=>{setSelectedCollection(null);openMonthlyModal()}}>수정</button></article>:<p className="empty">이 컬렉션에 등록된 월간 배지가 없습니다.</p>):events.filter(item=>item.collection_id===selectedCollection.id).map(item=><article key={item.id}><div className="reward-collection-badge-admin-main">{item.reward_image_path?<img src={imageUrl(item.reward_image_path)} alt=""/>:<span className="reward-image-placeholder">이미지 미등록</span>}<div><b className="reward-text-lines">{(item.reward_name||item.title)?.replace(/\/n/g,'\n')}</b><small>{item.is_active?'사용 중':'사용 중지'}</small></div></div><button type="button" className="text-button" onClick={()=>{setSelectedCollection(null);openEdit(item)}}>수정</button></article>)}</div>{selectedCollection.collection_type==='point'&&milestones.filter(item=>item.collection_id===selectedCollection.id).length===0&&<p className="empty">등록된 누적 포인트 배지가 없습니다.</p>}{selectedCollection.collection_type==='event'&&events.filter(item=>item.collection_id===selectedCollection.id).length===0&&<p className="empty">등록된 이벤트 배지가 없습니다.</p>}</section></div>}
    {monthlyModal&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setMonthlyModal(false)}}><section className="reward-modal reward-milestone-modal" role="dialog" aria-modal="true" aria-labelledby="monthly-reward-modal-title"><div className="reward-modal-heading"><div><div className="eyebrow">MONTHLY REWARD</div><h2 id="monthly-reward-modal-title">{monthlySetting?'월간 보상 수정':'월간 보상 추가'}</h2></div><button type="button" className="quiet" onClick={()=>setMonthlyModal(false)}>닫기</button></div><form className="reward-event-form" onSubmit={saveMonthlyReward}><div className="form-grid"><label>소속 컬렉션<select value={monthlyForm.collection_id} onChange={e=>setMonthlyForm(v=>({...v,collection_id:e.target.value}))} required><option value="">컬렉션 선택</option>{collections.filter(item=>item.collection_type==='monthly'&&(item.is_active||item.id===monthlyForm.collection_id)).map(item=><option key={item.id} value={item.id}>{item.name}{item.is_active?'':' (사용 중지)'}</option>)}</select></label><label>보상 이름<input value={monthlyForm.reward_name} onChange={e=>setMonthlyForm(v=>({...v,reward_name:e.target.value}))} maxLength="80" required placeholder="예: 꾸준한 실천상"/></label><label>달성 기준(%)<input type="number" min="1" max="100" value={monthlyForm.threshold} onChange={e=>setMonthlyForm(v=>({...v,threshold:e.target.value}))} required/><small>월간 일정 이행률이 이 기준 이상이면 지급합니다.</small></label><label>첫 집계 월<input type="month" value={monthlyForm.active_from} onChange={e=>setMonthlyForm(v=>({...v,active_from:e.target.value}))} required/><small>선택한 달의 1일부터 말일까지 집계하고, 다음 달 1일에 달성 여부를 확인합니다.</small></label><label className="wide">보상 설명<textarea rows="2" value={monthlyForm.reward_description} onChange={e=>setMonthlyForm(v=>({...v,reward_description:e.target.value}))} placeholder="아이에게 보여줄 보상 설명을 입력하세요."/></label><label className="wide reward-image-upload">보상 이미지 <small>PNG, JPG, WEBP · 2MB 이하</small><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>selectRewardImage(e.target.files?.[0]||null)}/>{rewardImagePreview&&<div className="reward-image-preview"><img src={rewardImagePreview} alt="보상 이미지 미리보기"/><button type="button" className="text-button" onClick={()=>{selectRewardImage(null);setRemoveRewardImage(true)}}>이미지 변경</button></div>}</label></div><div className="form-actions"><button type="button" className="quiet" onClick={()=>setMonthlyModal(false)} disabled={saving}>취소</button><button className="primary" disabled={saving}>{saving?'저장 중…':'저장하기'}</button></div></form></section></div>}
    {modalOpen&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeEventModal()}}><section className="reward-modal" role="dialog" aria-modal="true" aria-labelledby="reward-modal-title">
      <div className="reward-modal-heading"><div><div className="eyebrow">{editingEvent?'EDIT EVENT':'NEW EVENT'}</div><h2 id="reward-modal-title">{editingEvent?'이벤트 수정':'새 이벤트 만들기'}</h2></div><button type="button" className="quiet" onClick={closeEventModal}>닫기</button></div>
      <form className="reward-event-form" onSubmit={submit}><div className="form-grid">
        <label>소속 컬렉션<select value={form.collection_id||''} onChange={e=>setField('collection_id',e.target.value)} required><option value="">컬렉션 선택</option>{collections.filter(item=>item.collection_type==='event'&&(item.is_active||item.id===form.collection_id)).map(item=><option key={item.id} value={item.id}>{item.name}{item.is_active?'':' (사용 중지)'}</option>)}</select></label>
        <label>보상 이름 <small>/n을 입력하면 해당 위치에서 줄바꿈됩니다.</small><textarea rows="2" value={form.reward_name} onChange={e=>setField('reward_name',e.target.value)} maxLength="80" required placeholder="예: 독서 탐험가"/></label>
        
        <label>달성 조건<select value={form.condition_type} onChange={e=>{setField('condition_type',e.target.value);if(e.target.value==='manual')setField('grant_mode','manual')}}><option value="learning_notes">배움노트 작성 개수</option><option value="consecutive_days">연속 실천 일수</option><option value="manual">특별 지급</option></select></label>
        {form.condition_type!=='manual'&&<label>목표 수치<input type="number" min="1" max="9999" value={form.condition_value} onChange={e=>setField('condition_value',e.target.value)} required/></label>}
        {(form.condition_type==='learning_notes')&&<label>과목 제한 <small>선택하지 않으면 전체 과목</small><select value={form.subject} onChange={e=>setField('subject',e.target.value)}><option value="">전체 과목</option>{SUBJECTS.map(s=><option key={s} value={s}>{s}</option>)}</select></label>}
        <label>지급 방식<select value={form.grant_mode} disabled={form.condition_type==='manual'} onChange={e=>setField('grant_mode',e.target.value)}><option value="auto">자동 지급</option><option value="manual">수동 지급</option></select></label>
        <label className="wide">보상 설명 <small>선택 · /n을 입력하면 해당 위치에서 줄바꿈됩니다.</small><textarea rows="3" value={form.reward_description} onChange={e=>setField('reward_description',e.target.value)} placeholder="아이에게 보여줄 보상 설명을 입력하세요."/></label>
        <label className="wide reward-image-upload">보상 디자인 이미지 <small>PNG, JPG, WEBP · 2MB 이하</small><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>selectImage(e.target.files?.[0]||null)}/>{imagePreview&&<div className="reward-image-preview"><img src={imagePreview} alt="보상 이미지 미리보기"/><button type="button" className="text-button" onClick={()=>{selectImage(null);setRemoveExistingImage(true)}}>이미지 변경</button></div>}</label>
      </div>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={closeEventModal} disabled={saving}>취소</button><button className="primary" disabled={saving}>{saving?'저장 중…':editingEvent?'수정 저장':'이벤트 등록하기'}</button></div></form>
    </section></div>}
    {deleteTarget&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setDeleteTarget(null)}}><section className="reward-modal reward-milestone-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-event-title"><div className="reward-modal-heading"><div><div className="eyebrow">DELETE EVENT</div><h2 id="delete-event-title">이벤트 삭제</h2></div></div><p><strong>{deleteTarget.event.reward_name||deleteTarget.event.title}</strong> 이벤트를 삭제합니다.</p>{deleteTarget.count>0?<><p>이미 지급된 배지와 지급 기록이 <strong>{deleteTarget.count}건</strong> 있습니다. 어떻게 처리할까요?</p><div className="form-actions"><button type="button" className="quiet" onClick={()=>setDeleteTarget(null)} disabled={saving}>취소</button><button type="button" className="quiet" onClick={()=>confirmDeleteEvent(false)} disabled={saving}>설정만 삭제 · 기록 보존</button><button type="button" className="primary" onClick={()=>confirmDeleteEvent(true)} disabled={saving}>{saving?'삭제 중…':'모두 삭제'}</button></div></>:<><p>지급된 배지 기록은 없습니다. 이벤트 설정을 삭제하시겠습니까?</p><div className="form-actions"><button type="button" className="quiet" onClick={()=>setDeleteTarget(null)} disabled={saving}>취소</button><button type="button" className="primary" onClick={()=>confirmDeleteEvent(false)} disabled={saving}>{saving?'삭제 중…':'이벤트 삭제'}</button></div></>}</section></div>}
    {milestoneModal&&<div className="reward-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setMilestoneModal(false)}}><section className="reward-modal reward-milestone-modal" role="dialog" aria-modal="true" aria-labelledby="milestone-modal-title"><div className="reward-modal-heading"><div><div className="eyebrow">POINT MILESTONE</div><h2 id="milestone-modal-title">{editingMilestone?'누적 포인트 보상 수정':'누적 포인트 보상 추가'}</h2></div><button type="button" className="quiet" onClick={()=>setMilestoneModal(false)}>닫기</button></div><form className="reward-event-form" onSubmit={saveMilestone}><div className="form-grid"><label>필요 포인트<input type="number" min="1" value={milestoneForm.points_required} onChange={e=>setMilestoneForm(v=>({...v,points_required:e.target.value}))} required/></label><label>보상 이름<input value={milestoneForm.reward_name} onChange={e=>setMilestoneForm(v=>({...v,reward_name:e.target.value}))} maxLength="80" required/></label><label className="wide reward-image-upload">보상 이미지 <small>PNG, JPG, WEBP · 2MB 이하</small><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>selectRewardImage(e.target.files?.[0]||null)}/>{rewardImagePreview&&<div className="reward-image-preview"><img src={rewardImagePreview} alt="보상 이미지 미리보기"/><button type="button" className="text-button" onClick={()=>{selectRewardImage(null);setRemoveRewardImage(true)}}>이미지 변경</button></div>}</label></div>{error&&<p className="error">{error}</p>}<div className="form-actions"><button type="button" className="quiet" onClick={()=>setMilestoneModal(false)}>취소</button><button className="primary" disabled={saving}>{saving?'저장 중…':'저장하기'}</button></div></form></section></div>}
  </section>
}
function Dashboard({session}){
  const[children,setChildren]=useState([]),[schedules,setSchedules]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[editor,setEditor]=useState(null),[details,setDetails]=useState(null),[filter,setFilter]=useState('active'),[childFilter,setChildFilter]=useState('all'),[statsChildId,setStatsChildId]=useState('SB');
  const[view,setView]=useState('schedules'),[statsPeriod,setStatsPeriod]=useState('month'),[occurrences,setOccurrences]=useState([]),[notes,setNotes]=useState([]),[statsLoading,setStatsLoading]=useState(false),[statsError,setStatsError]=useState(''),[statsLoaded,setStatsLoaded]=useState(false);
  async function load(){
    setLoading(true);setError('');
    const[c,s]=await Promise.all([supabase.from('children').select('id,display_name').order('id'),supabase.from('schedules').select('id,child_id,subject,activity_name,default_weekdays,default_time,default_content,start_date,end_date,is_active').order('created_at',{ascending:false})]);
    if(c.error||s.error)setError('데이터를 불러오지 못했습니다. 연결과 권한을 확인해 주세요.');
    else{setChildren(c.data||[]);setSchedules(s.data||[]);try{await syncScheduleOccurrences(supabase,s.data||[])}catch(err){console.error(err);setError('날짜별 일정을 생성하지 못했습니다. 데이터 권한과 연결을 확인해 주세요.')}}
    setLoading(false)
  }
  useEffect(()=>{load()},[]);
  async function fetchAllRows(table,columns,orderColumn){
    const rows=[];let from=0;
    while(true){
      const{data,error}=await supabase.from(table).select(columns).order(orderColumn,{ascending:true}).order('id',{ascending:true}).range(from,from+999);
      if(error)throw error;
      rows.push(...(data||[]));
      if(!data||data.length<1000)break;
      from+=1000;
    }
    return rows;
  }
  async function loadStats(){
    setStatsLoading(true);setStatsError('');
    try{
      const[o,n]=await Promise.all([
        fetchAllRows('schedule_occurrences','id,child_id,schedule_id,scheduled_date,status','scheduled_date'),
        fetchAllRows('learning_notes','id,child_id,record_date,subject,title,content','record_date')
      ]);
      setOccurrences(o);setNotes(n);setStatsLoaded(true);
    }catch(err){console.error(err);setStatsError('통계 데이터를 불러오지 못했습니다. 연결과 권한을 확인해 주세요.')}
    finally{setStatsLoading(false)}
  }
  async function openStats(){setView('stats');await loadStats()}
  async function active(s){
    const nextActive=!s.is_active;
    const{error}=await supabase.from('schedules').update({is_active:nextActive}).eq('id',s.id);
    if(error){setError('일정 상태를 변경하지 못했습니다.');return}
    let warning='';
    if(!nextActive){
      const{error:cancelError}=await supabase.from('schedule_occurrences')
        .update({status:'cancelled',updated_by:'parent'})
        .eq('schedule_id',s.id).eq('status','scheduled').gte('scheduled_date',today());
      if(cancelError){
        console.error(cancelError);
        warning='일정은 중지했지만 앞으로의 날짜별 일정을 정리하지 못했습니다. 아이 화면에서는 중지된 일정이 보이지 않도록 처리했습니다.';
      }
    }
    setStatsLoaded(false);
    await load();
    if(warning)setError(warning);
  }
  function saved(){setEditor(null);setStatsLoaded(false);load()}
  const shown=schedules.filter(s=>(filter==='all'||(filter==='active'?s.is_active:!s.is_active))&&(childFilter==='all'||s.child_id===childFilter));
  const scheduleMap=Object.fromEntries(schedules.map(s=>[s.id,s]));
  const todayDate=today();
  const monthStart=todayDate.slice(0,7)+'-01';
  const monthLastDay=new Date(Date.UTC(Number(todayDate.slice(0,4)),Number(todayDate.slice(5,7)),0)).getUTCDate();
  const periodStart=statsPeriod==='day'?todayDate:statsPeriod==='week'?mondayOf(todayDate):statsPeriod==='month'?monthStart:'0001-01-01';
  const periodEnd=statsPeriod==='day'?todayDate:statsPeriod==='week'?addDays(mondayOf(todayDate),6):statsPeriod==='month'?todayDate.slice(0,7)+'-'+pad(monthLastDay):todayDate;
  const selectedOccurrences=occurrences.filter(o=>o.scheduled_date>=periodStart&&o.scheduled_date<=periodEnd&&o.scheduled_date<=todayDate&&o.status!=='cancelled'&&o.child_id===statsChildId);
  const selectedNotes=notes.filter(n=>n.record_date>=periodStart&&n.record_date<=periodEnd&&n.record_date<=todayDate&&n.child_id===statsChildId);
  const completedCount=selectedOccurrences.filter(o=>o.status==='completed').length;
  const postponedCount=selectedOccurrences.filter(o=>o.status==='postponed').length;
  const skippedCount=selectedOccurrences.filter(o=>o.status==='skipped').length;
  const pendingCount=selectedOccurrences.filter(o=>o.status==='scheduled').length;
  const completionRate=selectedOccurrences.length?Math.round(completedCount/selectedOccurrences.length*100):0;
  const subjectStats=SUBJECTS.map(subject=>{
    const rows=selectedOccurrences.filter(o=>scheduleMap[o.schedule_id]?.subject===subject);
    const done=rows.filter(o=>o.status==='completed').length;
    return {subject,total:rows.length,done,rate:rows.length?Math.round(done/rows.length*100):0,notes:selectedNotes.filter(n=>n.subject===subject).length};
  });
  function bucketLabel(date){return date.slice(5).replace('-','/')}
  const trendBuckets=[];
  if(statsPeriod==='week'){
    const first=periodStart;
    for(let i=0;i<7;i++){const d=addDays(first,i);trendBuckets.push({start:d,end:d,label:['월','화','수','목','금','토','일'][i]})}
  }else if(statsPeriod==='month'){
    let cursor=periodStart;
    while(cursor<=periodEnd){
      const weekday=new Date(cursor+'T00:00:00.000Z').getUTCDay()||7;
      const end=[addDays(cursor,7-weekday),periodEnd].sort()[0];
      trendBuckets.push({start:cursor,end,label:cursor.slice(5).replace('-','/')+'–'+end.slice(5).replace('-','/')});
      cursor=addDays(end,1);
    }
  }
  const trendData=trendBuckets.map(bucket=>{
    const rows=selectedOccurrences.filter(o=>o.scheduled_date>=bucket.start&&o.scheduled_date<=bucket.end);
    return {period:bucket.label,total:rows.length,completed:rows.filter(o=>o.status==='completed').length};
  });
  const donutSegments=[
    {label:'완료',count:completedCount,color:'#83cfa8',className:'done'},
    {label:'미완료',count:pendingCount,color:'#a18ae9',className:'pending'},
    {label:'연기',count:postponedCount,color:'#e9ad82',className:'postponed'},
    {label:'건너뜀',count:skippedCount,color:'#b7aebe',className:'skipped'}
  ];
  let donutAngle=0;
  const donutGradient=selectedOccurrences.length? 'conic-gradient('+donutSegments.filter(x=>x.count>0).map(x=>{const start=donutAngle;donutAngle+=x.count/selectedOccurrences.length*360;return x.color+' '+start+'deg '+donutAngle+'deg'}).join(', ')+')':'conic-gradient(#e9e4f0 0deg 360deg)';
  const periodLabel=statsPeriod==='day'?'오늘':statsPeriod==='week'?'이번 주':statsPeriod==='month'?'이번 달':'월간 요약';
  const periodRangeLabel=statsPeriod==='summary'?'전체 기록':periodStart+' ~ '+periodEnd;
  const monthlyReviews=(()=>{
    const monthKeys=new Set([
      ...occurrences.filter(o=>o.child_id===statsChildId&&o.status!=='cancelled'&&o.scheduled_date<=todayDate).map(o=>o.scheduled_date.slice(0,7)),
      ...notes.filter(n=>n.child_id===statsChildId&&n.record_date<=todayDate).map(n=>n.record_date.slice(0,7))
    ]);
    const currentMonth=todayDate.slice(0,7);
    return [...monthKeys].sort((a,b)=>b.localeCompare(a)).map(month=>{
      const rows=occurrences.filter(o=>o.child_id===statsChildId&&o.status!=='cancelled'&&o.scheduled_date.slice(0,7)===month&&o.scheduled_date<=todayDate);
      const done=rows.filter(o=>o.status==='completed').length;
      const rate=rows.length?Math.round(done/rows.length*100):null;
      const monthNotes=notes.filter(n=>n.child_id===statsChildId&&n.record_date.slice(0,7)===month);
      const previousDate=new Date(month+'-01T00:00:00');
      previousDate.setMonth(previousDate.getMonth()-1);
      const previousMonth=previousDate.getFullYear()+'-'+pad(previousDate.getMonth()+1);
      const previousRows=occurrences.filter(o=>o.child_id===statsChildId&&o.status!=='cancelled'&&o.scheduled_date.slice(0,7)===previousMonth&&o.scheduled_date<=todayDate);
      const previousDone=previousRows.filter(o=>o.status==='completed').length;
      const previousRate=previousRows.length?Math.round(previousDone/previousRows.length*100):null;
      const change=rate!==null&&previousRate!==null&&previousRate>0?Math.round(((rate-previousRate)/previousRate)*1000)/10:null;
      const subjectRows=SUBJECTS.map(subject=>{
        const list=rows.filter(o=>scheduleMap[o.schedule_id]?.subject===subject);
        const subjectDone=list.filter(o=>o.status==='completed').length;
        return {subject,total:list.length,done:subjectDone,rate:list.length?Math.round(subjectDone/list.length*100):null};
      }).filter(x=>x.total>0);
      const maxRate=subjectRows.length?Math.max(...subjectRows.map(x=>x.rate)):null;
      const minRate=subjectRows.length?Math.min(...subjectRows.map(x=>x.rate)):null;
      const best=subjectRows.filter(x=>x.rate===maxRate);
      const worst=subjectRows.filter(x=>x.rate===minRate);
      const noteCounts=SUBJECTS.map(subject=>({subject,count:monthNotes.filter(n=>n.subject===subject).length})).filter(x=>x.count>0);
      const maxNotes=noteCounts.length?Math.max(...noteCounts.map(x=>x.count)):0;
      const topNotes=noteCounts.filter(x=>x.count===maxNotes);
      const title=change!==null&&change>=15?'지난달보다 한층 성장했어요!':change!==null&&change<=-15?'다시 리듬을 찾아가는 한 달이었어요!':rate===null?'배움의 흔적을 차곡차곡 쌓았어요!':rate>=90?'이번 달도 정말 알차게 보냈어요!':rate>=80?'꾸준한 실천이 돋보이는 한 달이었어요!':rate>=70?'조금씩 더 나아가는 한 달이었어요!':rate>=50?'한 걸음씩 성장해가는 중이에요!':'새로운 습관을 만들어가는 한 달이었어요!';
      const rateSentence=rate===null?'이번 달에는 일정 기록이 없어 완료율을 계산하지 않았습니다.':rate>=90?'계획한 일정을 대부분 완료하며 매우 높은 이행률을 보여주었습니다.':rate>=80?'계획한 일정의 상당 부분을 완료하며 꾸준한 모습을 보여주었습니다.':rate>=70?'전반적으로 양호한 일정 이행률을 보여주었습니다.':rate>=50?'계획한 일정 중 절반 이상을 완료했으며, 일정 이행률을 조금 더 높여갈 여지가 있습니다.':'이번 달에는 계획한 일정의 완료 비율이 다소 낮게 나타났습니다.';
      const changeSentence=change===null?(previousRate===0&&rate!==null&&rate>0?'지난달에는 완료한 일정이 없었지만 이번 달에는 완료한 일정이 생겼습니다.':''):change>0?'지난달보다 '+change.toFixed(1)+'% 상승해 조금씩 나아지는 모습을 보여주었습니다.':change<0?'지난달보다 '+Math.abs(change).toFixed(1)+'% 하락했습니다.':'지난달과 비슷한 수준을 유지했습니다.';
      const subjectSentence=best.length&&worst.length?(maxRate===minRate?'과목별 완료율은 큰 차이 없이 전반적으로 고른 모습을 보여주었습니다.':'가장 높은 완료율을 보인 과목은 '+best.map(x=>x.subject).join('·')+'('+maxRate+'%)이고, 상대적으로 낮은 과목은 '+worst.map(x=>x.subject).join('·')+'('+minRate+'%)입니다.'):best.length?'특히 '+best.map(x=>x.subject).join('·')+'('+maxRate+'%)에서 좋은 이행 모습을 보여주었습니다.':rows.length?'이번 달은 과목별 일정을 비교하기에는 기록이 충분하지 않습니다.':'';
      const noteSentence=monthNotes.length===0?'이번 달에는 배움노트 기록이 없습니다.':'이번 달 배움노트는 총 '+monthNotes.length+'건으로, '+(topNotes.length?'특히 '+topNotes.map(x=>x.subject).join('과 ')+' 관련 기록이 가장 많았습니다.':'여러 과목에 걸쳐 배움의 흔적을 남겼습니다.');
      const closing=rate!==null&&rate<70?'다음 달에는 실천할 수 있는 학습 계획부터 차근차근 살펴보면 좋겠습니다.':change!==null&&change>0?'이번 달의 긍정적인 변화를 다음 달에도 이어가면 좋겠습니다.':topNotes.length?'배움노트에 생각과 경험을 계속 기록하며 학습의 깊이를 더해가면 좋겠습니다.':'지금의 학습 흐름을 이어가며 다음 달에도 새로운 배움에 도전하면 좋겠습니다.';
      return {month,rate,done,total:rows.length,change,title,rateSentence,changeSentence,subjectSentence,noteSentence,closing,isCurrentMonth:month===currentMonth,bestSubjects:best.map(x=>x.subject),worstSubjects:worst.map(x=>x.subject),maxRate,minRate,topNoteSubjects:topNotes.map(x=>x.subject),noteCount:monthNotes.length};
    });
  })();
  const trendMax=Math.max(1,...trendData.map(d=>d.total));
  return <main className="page">
    <header className="topbar"><div><h1>우리집 학습 관리</h1></div><div className="topbar-actions"><span className="admin-tag">관리용</span><button className="quiet" onClick={()=>supabase.auth.signOut()}>로그아웃</button></div></header>
    <section className="welcome"><div><span className="muted">부모 관리 화면</span><h2>아이들의 일정을 관리해요.</h2><small>{session.user.email}</small></div></section>
    {error&&<p className="error notice">{error}</p>}
    <nav className="parent-main-tabs" aria-label="부모 화면 메뉴">
      <button type="button" className={view==='schedules'?'active':''} onClick={()=>setView('schedules')}>일정 관리</button>
      <button type="button" className={view==='stats'?'active':''} onClick={openStats}>성장 통계</button>
      <button type="button" className={view==='rewards'?'active':''} onClick={()=>setView('rewards')}>보상 관리</button>
    </nav>
    {view==='schedules'&&<div className="filter-tabs child-filter-tabs">{[['all','전체'],['SB','승빈'],['SJ','승준']].map(([v,t])=><button key={v} className={childFilter===v?'chosen':''} onClick={()=>setChildFilter(v)}>{t}</button>)}</div>}
    {view==='stats'&&<div className="filter-tabs child-filter-tabs stats-child-tabs">{[['SB','승빈'],['SJ','승준']].map(([v,t])=><button type="button" key={v} className={statsChildId===v?'chosen':''} onClick={()=>setStatsChildId(v)}>{t}</button>)}</div>}
    {view==='rewards'?<RewardsAdmin children={children} userId={session.user.id}/>:view==='schedules'?<section className="section">
      <div className="heading"><div><div className="eyebrow">RECURRING SCHEDULES</div><h2>일정 관리</h2></div><button className="primary add-button" onClick={()=>setEditor(editor===false?null:false)}>{editor===false?'닫기':'+ 일정 등록'}</button></div>
      <div className="filter-tabs">{[['active','진행 중'],['inactive','중지됨'],['all','전체']].map(([v,t])=><button key={v} className={filter===v?'chosen':''} onClick={()=>setFilter(v)}>{t}</button>)}</div>
      {loading?<p className="empty">불러오는 중입니다…</p>:<div className="schedule-list">{shown.map(s=><article className={'schedule '+(s.is_active?'':'inactive')} key={s.id}><span className={'child-tag child-tag-'+s.child_id.toLowerCase()}>{childLabel(s.child_id)}</span><div className="schedule-name"><b>{s.activity_name||s.subject}</b>{s.activity_name&&<small>{s.subject}</small>}<small>{s.start_date===s.end_date?'단발 일정 · '+s.start_date:(s.default_weekdays||[]).slice().sort((a,b)=>a-b).map(d=>DAYS[d-1]).join(' · ')+' · '+s.start_date+(s.end_date?' ~ '+s.end_date:'')}</small>{s.default_content&&<small className="content-preview">{s.default_content}</small>}</div><span className="time">{s.default_time?.slice(0,5)||'시간 미정'}</span><div className="schedule-actions"><button className="text-button" onClick={()=>{setDetails(null);setEditor(s)}}>수정</button>{s.start_date!==s.end_date&&<button className="text-button" onClick={()=>{setEditor(null);setDetails(details===s.id?null:s.id)}}>주별·날짜별 관리</button>}<button className="text-button" onClick={()=>active(s)}>{s.is_active?'중지':'재개'}</button></div></article>)}{!shown.length&&<p className="empty">{filter==='active'?'진행 중인 일정이 없습니다.':'해당하는 일정이 없습니다.'}</p>}</div>}
    </section>:<section className="section stats-section">
      <div className="heading"><div><div className="eyebrow">LEARNING INSIGHTS</div><h2>{childLabel(statsChildId)} 성장 통계</h2></div></div>
      <div className="stats-toolbar"><div className="filter-tabs stats-period-tabs">{[['day','오늘'],['week','이번 주'],['month','이번 달']].map(([v,t])=><button type="button" key={v} className={statsPeriod===v?'chosen':''} onClick={()=>setStatsPeriod(v)}>{t}</button>)}</div><button type="button" className={'quiet stats-summary-button '+(statsPeriod==='summary'?'chosen':'')} onClick={()=>setStatsPeriod('summary')}>요약</button><span>{periodLabel} · {childLabel(statsChildId)} · {periodRangeLabel}</span></div>
      {statsLoading?<p className="empty">통계 데이터를 불러오는 중입니다…</p>:statsError?<p className="error">{statsError}</p>:!statsLoaded?<p className="empty">통계 데이터를 불러와 주세요.</p>:<>

        {statsPeriod==='summary'?<div className="monthly-review-list">
          {monthlyReviews.length===0?<p className="empty">아직 확인할 수 있는 지난달 학습 기록이 없습니다.</p>:monthlyReviews.map(review=><article className="monthly-review-card" key={review.month}>
            <div className="monthly-review-meta"><span>MONTHLY REVIEW</span><time>{review.month.slice(0,4)}년 {Number(review.month.slice(5))}월{review.isCurrentMonth?' · 진행 중':''}</time></div>
            <h3>{review.title}</h3>
            <h4>{childLabel(statsChildId)}이의 {Number(review.month.slice(5))}월</h4>
            <p>이번 달 {childLabel(statsChildId)}이는 {review.rate===null?'기록된 일정이 없습니다.':<>계획한 일정의 <strong className="review-number">{review.rate}%</strong>를 완료했습니다. {review.rateSentence}</>} {review.change!==null?<>지난달보다 <strong className={review.change>=0?'review-change positive':'review-change negative'}>{Math.abs(review.change).toFixed(1)}%</strong> {review.change>0?'상승해 조금씩 나아지는 모습을 보여주었습니다.':review.change<0?'하락했습니다.':'변화 없이 비슷한 수준을 유지했습니다.'}</>:review.changeSentence}</p>
            {review.subjectSentence&&<p>{review.maxRate!==null&&review.maxRate===review.minRate?<>과목별 완료율은 <strong className="review-subject">{review.bestSubjects.join('·')}</strong>을 포함해 큰 차이 없이 고른 모습을 보여주었습니다.</>:review.bestSubjects.length&&review.worstSubjects.length?<>가장 높은 완료율을 보인 과목은 <strong className="review-subject">{review.bestSubjects.join('·')}({review.maxRate}%)</strong>이고, 상대적으로 낮은 과목은 <strong className="review-subject-alt">{review.worstSubjects.join('·')}({review.minRate}%)</strong>입니다.</>:<>이번 달은 과목별 일정을 비교하기에는 기록이 충분하지 않습니다.</>}</p>}
            <p>{review.noteCount===0?'이번 달에는 배움노트 기록이 없습니다.':<>이번 달 배움노트는 총 <strong className="review-note-count">{review.noteCount}건</strong>으로, 특히 <strong className="review-subject">{review.topNoteSubjects.join('·')}</strong> 관련 기록이 가장 많았습니다.</>} {review.closing}</p>
          </article>)}
        </div>:<>
        <div className="stats-summary-grid">
          <article className="stats-summary-card stats-rate"><span>일정 완료율</span><strong>{completionRate}%</strong><small>{completedCount} / {selectedOccurrences.length}건 완료</small><div className="stats-progress"><i style={{width:completionRate+'%'}}/></div></article>
          <article className="stats-summary-card"><span>완료</span><strong>{completedCount}<small>건</small></strong><small>완료 처리한 일정</small></article>
          <article className="stats-summary-card"><span>연기 · 건너뜀</span><strong>{postponedCount+skippedCount}<small>건</small></strong><small>연기 {postponedCount} · 건너뜀 {skippedCount}</small></article>
          <article className="stats-summary-card"><span>배움노트</span><strong>{selectedNotes.length}<small>건</small></strong><small>작성한 배움 기록</small></article>
        </div>
        <div className="stats-panel">
          <div className="stats-panel-heading"><div><h3>일정 진행 현황</h3><p>예정일이 지난 일정만 집계합니다. 미래 일정과 취소된 일정은 제외됩니다.</p></div></div>
          <div className="stats-status-grid">
            <div><span className="status-dot done"/>완료<strong>{completedCount}</strong></div>
            <div><span className="status-dot pending"/>미완료<strong>{pendingCount}</strong></div>
            <div><span className="status-dot postponed"/>연기<strong>{postponedCount}</strong></div>
            <div><span className="status-dot skipped"/>건너뜀<strong>{skippedCount}</strong></div>
          </div>
        </div>
        <div className="stats-panel">
          <div className="stats-panel-heading"><div><h3>{statsPeriod==='day'?'오늘 일정 현황':statsPeriod==='week'?'요일별 일정 추이':'주별 일정 추이'}</h3><p>{statsPeriod==='day'?'오늘 도래한 일정의 상태별 구성입니다.': '각 기간에 예정일이 도래한 일정과 완료한 일정입니다.'}</p></div></div>
          {statsPeriod==='day'?(selectedOccurrences.length>0?<div className="stats-donut-layout"><div className="stats-donut" style={{background:donutGradient}}><div className="stats-donut-hole"><strong>{selectedOccurrences.length}</strong><span>오늘 일정</span></div></div><div className="stats-donut-legend">{donutSegments.map(item=><div key={item.className}><span className={'status-dot '+item.className}/><span>{item.label}</span><strong>{item.count}건</strong><small>{Math.round(item.count/selectedOccurrences.length*100)}%</small></div>)}</div></div>:<p className="empty">오늘 도래한 일정이 없습니다.</p>):trendData.some(d=>d.total>0)?<><div className="stats-trend-legend"><span><i className="trend-total-key"/>도래한 일정</span><span><i className="trend-done-key"/>완료</span></div><div className="stats-trend-chart">{trendData.map(row=><div className="stats-trend-column" key={row.period}><div className="stats-trend-bars"><i className="trend-total-bar" style={{height:(row.total?Math.max(6,row.total/trendMax*100):0)+'%'}}/><i className="trend-done-bar" style={{height:(row.completed?Math.max(6,row.completed/trendMax*100):0)+'%'}}/></div><span>{row.period}</span><small>{row.completed}/{row.total}</small></div>)}</div></>:<p className="empty">선택한 기간에 도래한 일정이 없습니다.</p>}
        </div>
        <div className="stats-panel">
          <div className="stats-panel-heading"><div><h3>과목별 학습 현황</h3><p>일정은 도래한 횟수, 배움노트는 작성 건수 기준입니다.</p></div></div>
          <div className="stats-table-wrap"><table className="stats-table"><thead><tr><th>과목</th><th>일정</th><th>완료</th><th>완료율</th><th>배움노트</th></tr></thead><tbody>{subjectStats.map(row=><tr key={row.subject}><th>{row.subject}</th><td>{row.total}</td><td>{row.done}</td><td>{row.total?row.rate+'%':'—'}</td><td>{row.notes}</td></tr>)}</tbody><tfoot><tr><th>합계</th><td>{selectedOccurrences.length}</td><td>{completedCount}</td><td>{completionRate}%</td><td>{selectedNotes.length}</td></tr></tfoot></table></div>
        </div>
        </>}
      </>}
    </section>}
    {editor!==null&&<div className="admin-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setEditor(null)}}><section className="admin-modal" role="dialog" aria-modal="true" aria-label={editor?'일정 수정':'일정 등록'}><Editor key={editor?.id||'new'} children={children} initial={editor||null} onCancel={()=>setEditor(null)} onSaved={saved}/></section></div>}
    {details&&(()=>{const selected=schedules.find(x=>x.id===details);return selected?<div className="admin-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setDetails(null)}}><section className="admin-modal admin-details-modal" role="dialog" aria-modal="true" aria-label="주별·날짜별 일정 관리"><ScheduleDetails schedule={selected} onClose={()=>setDetails(null)} onChanged={()=>{setStatsLoaded(false);load()}}/></section></div>:null})()}
    <footer>날짜별 일정은 현재 주와 다음 3주까지 자동으로 준비됩니다. 완료·연기·개별 수정 기록은 반복 규칙 변경으로 덮어쓰지 않습니다.</footer>
  </main>
}
export default function App(){
  const[session,setSession]=useState(null);
  if(!configured)return <main className="auth"><section className="login-card"><div className="eyebrow">SETUP REQUIRED</div><h1>Supabase 연결 설정이 필요합니다.</h1><p className="muted">배포 환경에 Supabase URL과 publishable key를 등록해 주세요.</p></section></main>;
  if(new URLSearchParams(window.location.search).get('mode')==='child')return <ChildApp/>;return session?<Dashboard session={session}/>:<Login onLogin={setSession}/>;
}
