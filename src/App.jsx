import { useEffect, useState } from 'react';
import { configured, supabase } from './lib/supabase.js';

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

function Dashboard({session}) {
  const [children,setChildren]=useState([]); const [schedules,setSchedules]=useState([]);
  const [loading,setLoading]=useState(true); const [error,setError]=useState('');
  useEffect(()=>{let active=true;
    async function load(){
      const [c,s]=await Promise.all([
        supabase.from('children').select('id,display_name').order('id'),
        supabase.from('schedules').select('id,child_id,subject,default_weekdays,default_time').eq('is_active',true).order('created_at')
      ]);
      if(!active)return;
      if(c.error||s.error)setError('데이터를 불러오지 못했습니다. Supabase 연결과 권한을 확인해 주세요.');
      else {setChildren(c.data??[]);setSchedules(s.data??[]);}
      setLoading(false);
    }
    load(); return ()=>{active=false};
  },[]);
  const days=['월','화','수','목','금','토','일'];
  return <main className="page"><header className="topbar"><div><div className="eyebrow">FAMILY LEARNING</div><h1>우리집 스케줄</h1></div><button className="quiet" onClick={()=>supabase.auth.signOut()}>로그아웃</button></header>
    <section className="welcome"><div><span className="muted">부모 관리 화면</span><h2>아이들의 일정을 관리해요.</h2><small>{session.user.email}</small></div><div className="mark">家</div></section>
    {error&&<p className="error notice">{error}</p>}
    {loading?<p className="empty">데이터를 불러오는 중입니다…</p>:<>
      <section className="section"><div className="heading"><div><div className="eyebrow">CHILDREN</div><h2>아이</h2></div><span className="count">{children.length}명</span></div>
        <div className="children">{children.map(c=><article className="child" key={c.id}><b>{c.id}</b><span>{c.display_name}</span></article>)}{!children.length&&<p className="empty">등록된 아이가 없습니다.</p>}</div>
      </section>
      <section className="section"><div className="heading"><div><div className="eyebrow">RECURRING SCHEDULES</div><h2>반복 일정</h2></div><span className="count">{schedules.length}개</span></div>
        <div className="schedule-list">{schedules.map(s=><article className="schedule" key={s.id}><span className="child-tag">{s.child_id}</span><div className="schedule-name"><b>{s.subject}</b><small>{(s.default_weekdays??[]).slice().sort((a,b)=>a-b).map(d=>days[d-1]).join(' · ')}</small></div><span className="time">{s.default_time?.slice(0,5)??'시간 미정'}</span></article>)}{!schedules.length&&<p className="empty">아직 등록된 반복 일정이 없습니다.</p>}</div>
      </section></>}
    <footer>기존 Kids Learning Archive Supabase와 연결됩니다.</footer>
  </main>;
}

export default function App(){
  const [session,setSession]=useState(null); const [checking,setChecking]=useState(true);
  useEffect(()=>{if(!configured){setChecking(false);return;}
    supabase.auth.getSession().then(({data})=>{setSession(data.session);setChecking(false);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>setSession(s));
    return ()=>subscription.unsubscribe();
  },[]);
  if(!configured)return <main className="auth"><section className="login-card"><div className="eyebrow">SETUP REQUIRED</div><h1>Supabase 연결 설정이 필요합니다.</h1><p className="muted">배포 환경에 Supabase URL과 publishable key를 등록해 주세요.</p></section></main>;
  if(checking)return <main className="auth"><p className="muted">로그인 상태를 확인하고 있습니다…</p></main>;
  return session?<Dashboard session={session}/>:<Login onLogin={setSession}/>;
}