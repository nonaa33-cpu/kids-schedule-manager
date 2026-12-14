import { useEffect, useState } from 'react';
import { configured, supabase } from './lib/supabase.js';

const DAYS=['월','화','수','목','금','토','일'];
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};

function Login({ onLogin }) {
  const [email,setEmail]=useState(''); const [password,setPassword]=useState('');
  const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    const {data,error}=await supabase.auth.signInWithPassword({email,password});
    setBusy(false); if(error) setError('로그인 정보를 확인해 주세요.'); else onLogin(data.session);
  }
  return <main className="auth"><section className="login-card"><div className="eyebrow">FAMILY LEARNING</div><h1>우리집 스케줄</h1><p className="muted">부모 계정으로 로그인해 주세요.</p>
    <form onSubmit={submit}><label>이메일<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
    <label>비밀번호<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>
    {error&&<p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'로그인 중…':'로그인'}</button></form>
  </section></main>;
}

const emptyForm=()=>({child_id:'',subject:'',default_weekdays:[1,3,5],default_time:'',default_content:'',start_date:today(),end_date:''});

function ScheduleForm({children,initial,onCancel,onSaved}) {
  const [form,setForm]=useState(()=>initial?{...initial,default_weekdays:initial.default_weekdays??[],default_time:initial.default_time?.slice(0,5)??'',end_date:initial.end_date??''}:emptyForm());
  const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  function change(key,value){setForm(old=>({...old,[key]:value}));}
  function toggleDay(day){change('default_weekdays',form.default_weekdays.includes(day)?form.default_weekdays.filter(x=>x!==day):[...form.default_weekdays,day].sort((a,b)=>a-b));}
  async function submit(e){
    e.preventDefault();setError('');
    if(!form.default_weekdays.length){setError('반복 요일을 하나 이상 선택해 주세요.');return;}
    if(form.end_date&&form.end_date<form.start_date){setError('종료일은 시작일보다 빠를 수 없습니다.');return;}
    setBusy(true);
    const payload={child_id:form.child_id,subject:form.subject.trim(),default_weekdays:form.default_weekdays,default_time:form.default_time||null,default_content:form.default_content.trim()||null,start_date:form.start_date,end_date:form.end_date||null};
    const result=initial
      ? await supabase.from('schedules').update(payload).eq('id',initial.id)
      : await supabase.from('schedules').insert(payload);
    setBusy(false);
    if(result.error){setError('저장하지 못했습니다. 입력값과 권한을 확인해 주세요.');return;}
    onSaved();
  }
  return <form className="schedule-form" onSubmit={submit}>
    <div className="form-title"><div><div className="eyebrow">{initial?'EDIT SCHEDULE':'NEW SCHEDULE'}</div><h3>{initial?'반복 일정 수정':'새 반복 일정 등록'}</h3></div></div>
    <div className="form-grid">
      <label>아이<select value={form.child_id} onChange={e=>change('child_id',e.target.value)} required><option value="">선택해 주세요</option>{children.map(c=><option key={c.id} value={c.id}>{c.display_name} ({c.id})</option>)}</select></label>
      <label>과목 / 활동<input value={form.subject} onChange={e=>change('subject',e.target.value)} placeholder="예: 수학 공부" required maxLength={80}/></label>
      <fieldset className="weekday-field"><legend>반복 요일</legend><div className="weekday-options">{DAYS.map((day,i)=><label className={form.default_weekdays.includes(i+1)?'day selected':'day'} key={day}><input type="checkbox" checked={form.default_weekdays.includes(i+1)} onChange={()=>toggleDay(i+1)}/>{day}</label>)}</div></fieldset>
      <label>기본 시간 <span className="optional">선택</span><input type="time" value={form.default_time} onChange={e=>change('default_time',e.target.value)}/></label>
      <label>시작일<input type="date" value={form.start_date} onChange={e=>change('start_date',e.target.value)} required/></label>
      <label>종료일 <span className="optional">없으면 계속 반복</span><input type="date" min={form.start_date} value={form.end_date} onChange={e=>change('end_date',e.target.value)}/></label>
      <label className="wide">기본 학습 내용 <span className="optional">선택</span><textarea rows="3" value={form.default_content} onChange={e=>change('default_content',e.target.value)} placeholder="아이에게 보여줄 안내나 학습 내용을 입력하세요."/></label>
    </div>
    {error&&<p className="error">{error}</p>}
    <div className="form-actions"><button type="button" className="quiet" onClick={onCancel}>취소</button><button className="primary" disabled={busy}>{busy?'저장 중…':'저장하기'}</button></div>
  </form>;
}

function Dashboard({session}){
  const [children,setChildren]=useState([]);const [schedules,setSchedules]=useState([]);
  const [loading,setLoading]=useState(true);const [error,setError]=useState('');
  const [formOpen,setFormOpen]=useState(false);const [editing,setEditing]=useState(null);
  const [filter,setFilter]=useState('active');const [notice,setNotice]=useState('');
  async function load(){
    setLoading(true);setError('');
    const [c,s]=await Promise.all([
      supabase.from('children').select('id,display_name').order('id'),
      supabase.from('schedules').select('id,child_id,subject,default_weekdays,default_time,default_content,start_date,end_date,is_active').order('created_at',{ascending:false})
    ]);
    if(c.error||s.error)setError('데이터를 불러오지 못했습니다. Supabase 연결과 권한을 확인해 주세요.');
    else{setChildren(c.data??[]);setSchedules(s.data??[]);}
    setLoading(false);
  }
  useEffect(()=>{load();},[]);
  async function setActive(schedule){
    const {error}=await supabase.from('schedules').update({is_active:!schedule.is_active}).eq('id',schedule.id);
    if(error){setError('일정 상태를 변경하지 못했습니다.');return;}
    setNotice(schedule.is_active?'반복 일정을 중지했습니다.':'반복 일정을 다시 활성화했습니다.');
    load();
  }
  function saved(){setFormOpen(false);setEditing(null);setNotice('반복 일정을 저장했습니다.');load();}
  const visible=schedules.filter(s=>filter==='all'||(filter==='active'?s.is_active:!s.is_active));
  return <main className="page"><header className="topbar"><div><div className="eyebrow">FAMILY LEARNING</div><h1>우리집 스케줄</h1></div><button className="quiet" onClick={()=>supabase.auth.signOut()}>로그아웃</button></header>
    <section className="welcome"><div><span className="muted">부모 관리 화면</span><h2>아이들의 일정을 관리해요.</h2><small>{session.user.email}</small></div><div className="mark">家</div></section>
    {error&&<p className="error notice">{error}</p>}{notice&&<p className="success notice">{notice}</p>}
    <section className="section"><div className="heading"><div><div className="eyebrow">CHILDREN</div><h2>아이</h2></div><span className="count">{children.length}명</span></div>
      <div className="children">{children.map(c=><article className="child" key={c.id}><b>{c.id}</b><span>{c.display_name}</span></article>)}{!loading&&!children.length&&<p className="empty">등록된 아이가 없습니다.</p>}</div>
    </section>
    <section className="section"><div className="heading"><div><div className="eyebrow">RECURRING SCHEDULES</div><h2>반복 일정</h2></div><button className="primary add-button" onClick={()=>{setEditing(null);setFormOpen(v=>!v);}}>{formOpen?'닫기':'+ 일정 등록'}</button></div>
      {formOpen&&<ScheduleForm key={editing?.id??'new'} children={children} initial={editing} onCancel={()=>{setFormOpen(false);setEditing(null);}} onSaved={saved}/>}
      <div className="filter-tabs"><button className={filter==='active'?'chosen':''} onClick={()=>setFilter('active')}>진행 중</button><button className={filter==='inactive'?'chosen':''} onClick={()=>setFilter('inactive')}>중지됨</button><button className={filter==='all'?'chosen':''} onClick={()=>setFilter('all')}>전체</button></div>
      {loading?<p className="empty">불러오는 중입니다…</p>:<div className="schedule-list">{visible.map(s=><article className={`schedule ${s.is_active?'':'inactive'}`} key={s.id}>
        <span className="child-tag">{s.child_id}</span><div className="schedule-name"><b>{s.subject}</b><small>{(s.default_weekdays??[]).slice().sort((a,b)=>a-b).map(d=>DAYS[d-1]).join(' · ')} · {s.start_date}{s.end_date?` ~ ${s.end_date}`:''}</small>{s.default_content&&<small className="content-preview">{s.default_content}</small>}</div>
        <span className="time">{s.default_time?.slice(0,5)??'시간 미정'}</span>
        <div className="schedule-actions"><button className="text-button" onClick={()=>{setEditing(s);setFormOpen(true);window.scrollTo({top:0,behavior:'smooth'});}}>수정</button><button className="text-button" onClick={()=>setActive(s)}>{s.is_active?'중지':'재개'}</button></div>
      </article>)}{!visible.length&&<p className="empty">{filter==='active'?'진행 중인 반복 일정이 없습니다.': '해당하는 반복 일정이 없습니다.'}</p>}</div>}
    </section>
    <footer>기존 Kids Learning Archive Supabase와 연결됩니다. 반복 규칙을 등록·수정하는 화면이며, 아이 화면과 일정 발생일 생성은 다음 단계에서 연결합니다.</footer>
  </main>;
}

export default function App(){
  const [session,setSession]=useState(null);const [checking,setChecking]=useState(true);
  useEffect(()=>{if(!configured){setChecking(false);return;}
    supabase.auth.getSession().then(({data})=>{setSession(data.session);setChecking(false);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>setSession(s));
    return ()=>subscription.unsubscribe();
  },[]);
  if(!configured)return <main className="auth"><section className="login-card"><div className="eyebrow">SETUP REQUIRED</div><h1>Supabase 연결 설정이 필요합니다.</h1><p className="muted">배포 환경에 Supabase URL과 publishable key를 등록해 주세요.</p></section></main>;
  if(checking)return <main className="auth"><p className="muted">로그인 상태를 확인하고 있습니다…</p></main>;
  return session?<Dashboard session={session}/>:<Login onLogin={setSession}/>;
}