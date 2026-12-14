const pad=n=>String(n).padStart(2,'0');
export function localDateString(date=new Date()){
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
}
function addDays(iso,amount){
  const d=new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate()+amount);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;
}
function mondayOf(iso){
  const d=new Date(`${iso}T00:00:00.000Z`);
  const weekday=d.getUTCDay()||7;
  return addDays(iso,1-weekday);
}
function isoWeekday(iso){
  const day=new Date(`${iso}T00:00:00.000Z`).getUTCDay();
  return day||7;
}

/**
 * Fill the current Monday-start week and the following three weeks.
 * Past history and child/parent-customized occurrences are preserved.
 */
export async function syncScheduleOccurrences(client,schedules){
  const active=schedules.filter(schedule=>schedule.is_active);
  if(!active.length)return {inserted:0,updated:0,removed:0};
  const today=localDateString();
  const windowStart=mondayOf(today);
  const windowEnd=addDays(windowStart,27);
  const ids=active.map(schedule=>schedule.id);

  const [overrideResult,occurrenceResult]=await Promise.all([
    client.from('schedule_week_overrides')
      .select('schedule_id,week_start_date,weekdays')
      .in('schedule_id',ids)
      .gte('week_start_date',windowStart)
      .lte('week_start_date',windowEnd),
    client.from('schedule_occurrences')
      .select('id,schedule_id,original_date,scheduled_date,scheduled_time,scheduled_content,status,is_customized')
      .in('schedule_id',ids)
      .gte('original_date',windowStart)
      .lte('original_date',windowEnd)
  ]);
  if(overrideResult.error)throw overrideResult.error;
  if(occurrenceResult.error)throw occurrenceResult.error;

  const overrides=new Map((overrideResult.data||[]).map(row=>[
    `${row.schedule_id}|${row.week_start_date}`,row.weekdays
  ]));
  const existing=new Map((occurrenceResult.data||[]).map(row=>[
    `${row.schedule_id}|${row.original_date}`,row
  ]));
  const desired=new Map();

  for(const schedule of active){
    const first=schedule.start_date>windowStart?schedule.start_date:windowStart;
    const last=schedule.end_date&&schedule.end_date<windowEnd?schedule.end_date:windowEnd;
    if(first>last)continue;
    for(let date=first;date<=last;date=addDays(date,1)){
      const weekStart=mondayOf(date);
      const weekdays=overrides.get(`${schedule.id}|${weekStart}`)??schedule.default_weekdays;
      if(weekdays.includes(isoWeekday(date))){
        const key=`${schedule.id}|${date}`;
        desired.set(key,{
          schedule_id:schedule.id,
          child_id:schedule.child_id,
          original_date:date,
          scheduled_date:date,
          scheduled_time:schedule.default_time,
          scheduled_content:schedule.default_content
        });
      }
    }
  }

  const removeIds=[];
  const updateRows=[];
  for(const [key,row] of existing){
    const isDesired=desired.has(key);
    // Only generated, still-pending future rows may be recalculated.
    if(row.original_date>=today&&row.status==='scheduled'&&!row.is_customized){
      if(!isDesired){
        removeIds.push(row.id);
      }else{
        const next=desired.get(key);
        if(row.scheduled_time!==next.scheduled_time||row.scheduled_content!==next.scheduled_content){
          updateRows.push({id:row.id,scheduled_time:next.scheduled_time,scheduled_content:next.scheduled_content});
        }
      }
    }else if(row.original_date>=today&&row.status==='cancelled'&&isDesired){
      // A paused schedule's future rows are cancelled; restore them when the schedule resumes.
      const next=desired.get(key);
      updateRows.push({id:row.id,status:'scheduled',scheduled_time:next.scheduled_time,scheduled_content:next.scheduled_content});
    }
  }

  if(removeIds.length){
    const {error}=await client.from('schedule_occurrences').delete().in('id',removeIds);
    if(error)throw error;
  }
  for(const row of updateRows){
    const {error}=await client.from('schedule_occurrences')
      .update({status:row.status||'scheduled',scheduled_time:row.scheduled_time,scheduled_content:row.scheduled_content})
      .eq('id',row.id);
    if(error)throw error;
  }

  const inserts=[];
  for(const [key,row] of desired){
    if(!existing.has(key))inserts.push(row);
  }
  if(inserts.length){
    const {error}=await client.from('schedule_occurrences')
      .upsert(inserts,{onConflict:'schedule_id,original_date',ignoreDuplicates:true});
    if(error)throw error;
  }
  return {inserted:inserts.length,updated:updateRows.length,removed:removeIds.length};
}
