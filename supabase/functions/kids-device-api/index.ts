import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const envKey = (name: string, legacyName: string) => {
  const raw = Deno.env.get(name);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      return parsed.default ?? Object.values(parsed)[0];
    } catch {
      return raw;
    }
  }
  return Deno.env.get(legacyName) ?? "";
};

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const hashToken = async (token: string) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return hex(new Uint8Array(digest));
};

const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return hex(bytes);
};
const pointsForRate = (rate: number) => {
  if (rate <= 0) return 0;
  if (rate <= 40) return 3;
  if (rate <= 60) return 5;
  if (rate <= 80) return 7;
  if (rate < 100) return 9;
  return 10;
};

const seoulDate = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
};

const addDateDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const subtractMonths = (iso: string, months: number) => {
  const [year, month, day] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
};

async function evaluateRewardEvents(admin: any, userId: string, childId: string) {
  const { data: events, error } = await admin.from("reward_events").select("*")
    .eq("user_id", userId).eq("is_active", true).eq("grant_mode", "auto")
    .contains("child_scope", [childId]);
  if (error || !events?.length) return;

  for (const event of events) {
    const createdDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(event.created_at));
    let progress = 0;
    if (event.condition_type === "completed_schedules") {
      let query = admin.from("schedule_occurrences")
        .select("id,schedule:schedules(subject)")
        .eq("user_id", userId).eq("child_id", childId).eq("status", "completed")
        .gte("scheduled_date", createdDate);
      const { data } = await query;
      progress = (data ?? []).filter((row: any) => {
        const schedule = Array.isArray(row.schedule) ? row.schedule[0] : row.schedule;
        return !event.subject || schedule?.subject === event.subject;
      }).length;
    } else if (event.condition_type === "learning_notes") {
      let query = admin.from("learning_notes").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("child_id", childId)
        .gte("record_date", createdDate);
      if (event.subject) query = query.eq("subject", event.subject);
      const { count } = await query;
      progress = count ?? 0;
    } else if (event.condition_type === "consecutive_days") {
      const { data } = await admin.from("schedule_occurrences").select("scheduled_date")
        .eq("user_id", userId).eq("child_id", childId).eq("status", "completed")
        .gte("scheduled_date", createdDate)
        .order("scheduled_date");
      const days = [...new Set((data ?? []).map((row: any) => row.scheduled_date))] as string[];
      let run = 0;
      let best = 0;
      let previous = "";
      for (const day of days) {
        run = previous && addDateDays(previous, 1) === day ? run + 1 : 1;
        best = Math.max(best, run);
        previous = day;
      }
      progress = best;
    }
    if (progress < Number(event.condition_value)) continue;

    const { error: awardError } = await admin.from("reward_event_awards").upsert({
      user_id: userId,
      child_id: childId,
      event_id: event.id,
      reward_name: event.reward_name,
      reward_emoji: event.reward_emoji,
      reward_image_path: event.reward_image_path,
      reward_description: event.reward_description,
      collection_id: event.collection_id ?? null,
    }, { onConflict: "event_id,child_id", ignoreDuplicates: true });
    if (awardError) console.error("event reward award failed:", awardError.message);
  }
}


async function evaluateMonthlyCompletionReward(admin: any, userId: string, childId: string) {
  const { data: setting, error: settingError } = await admin.from("monthly_reward_settings")
    .select("*").eq("user_id", userId).eq("is_active", true).maybeSingle();
  if (settingError || !setting) return;

  if (setting.reward_image_path) {
    const { error: imageSyncError } = await admin.from("monthly_reward_awards")
      .update({ reward_image_path: setting.reward_image_path })
      .eq("user_id", userId).is("reward_image_path", null);
    if (imageSyncError) console.error("monthly reward image sync failed:", imageSyncError.message);
  }

  const seoulToday = seoulDate();
  const currentMonth = seoulToday.slice(0, 7) + "-01";
  const activeMonth = String(setting.active_from ?? seoulToday).slice(0, 7) + "-01";
  const firstEligible = activeMonth;
  const lastClosedMonth = addDateDays(currentMonth, -1).slice(0, 7) + "-01";
  if (firstEligible > lastClosedMonth) return;

  let month = firstEligible;
  while (month <= lastClosedMonth) {
    const [year, monthNumber] = month.split("-").map(Number);
    const nextMonth = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
    const monthEnd = addDateDays(nextMonth, -1);
    const [{ count: totalCount, error: totalError }, { count: completedCount, error: completedError }] = await Promise.all([
      admin.from("schedule_occurrences").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("child_id", childId)
        .gte("scheduled_date", month).lte("scheduled_date", monthEnd).neq("status", "cancelled"),
      admin.from("schedule_occurrences").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("child_id", childId)
        .gte("scheduled_date", month).lte("scheduled_date", monthEnd).eq("status", "completed"),
    ]);
    if (totalError || completedError) {
      console.error("monthly reward stats failed:", totalError?.message || completedError?.message);
      return;
    }
    const total = totalCount ?? 0;
    const completed = completedCount ?? 0;
    if (total > 0) {
      const rate = Math.round((completed / total) * 100);
      if (rate >= Number(setting.threshold)) {
        const { error: awardError } = await admin.from("monthly_reward_awards").upsert({
          user_id: userId,
          child_id: childId,
          reward_month: month,
          completion_rate: rate,
          completed_count: completed,
          total_count: total,
          reward_name: setting.reward_name,
          reward_emoji: setting.reward_emoji || "🏅",
          reward_description: setting.reward_description,
          reward_image_path: setting.reward_image_path,
          collection_id: setting.collection_id ?? null,
        }, { onConflict: "user_id,child_id,reward_month", ignoreDuplicates: true });
        if (awardError) console.error("monthly reward award failed:", awardError.message);
      }
    }
    month = nextMonth;
  }
}

async function settleDailyReward(
  admin: any,
  userId: string,
  childId: string,
  rewardDate: string,
  force = false,
) {
  const { data: rows, error } = await admin.from("schedule_occurrences")
    .select("id,status").eq("user_id", userId).eq("child_id", childId)
    .eq("scheduled_date", rewardDate).neq("status", "cancelled");
  if (error || !rows?.length) return null;
  if (!force && rows.some((row: any) => row.status === "scheduled")) return null;

  const total = rows.length;
  const completed = rows.filter((row: any) => row.status === "completed").length;
  const rate = total ? (completed / total) * 100 : 0;
  const points = pointsForRate(rate);
  const { data, error: awardError } = await admin.rpc("apply_daily_reward", {
    p_user_id: userId,
    p_child_id: childId,
    p_reward_date: rewardDate,
    p_completion_rate: rate,
    p_completed_count: completed,
    p_total_count: total,
    p_points: points,
  });
  if (awardError) {
    console.error("daily reward settlement failed:", awardError.message);
    return null;
  }
  const result = Array.isArray(data) ? data[0] : data;
  return result ?? null;
}

async function settlePastDays(admin: any, userId: string, childId: string, today: string) {
  const [{ data, error }, { data: awarded, error: awardLookupError }] = await Promise.all([
    admin.from("schedule_occurrences").select("scheduled_date")
      .eq("user_id", userId).eq("child_id", childId).lt("scheduled_date", today)
      .neq("status", "cancelled").order("scheduled_date"),
    admin.from("daily_reward_awards").select("reward_date")
      .eq("user_id", userId).eq("child_id", childId),
  ]);
  if (error || awardLookupError || !data?.length) return;
  const completedDates = new Set((awarded ?? []).map((row: any) => row.reward_date));
  const dates = [...new Set(data.map((row: any) => row.scheduled_date))] as string[];
  for (const date of dates) {
    if (!completedDates.has(date)) await settleDailyReward(admin, userId, childId, date, true);
  }
}


Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const publishableKey = envKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const secretKey = envKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !publishableKey || !secretKey) {
    return json({ error: "Server configuration is incomplete" }, 500);
  }

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const action = String(body.action ?? "");
    const authHeader = req.headers.get("Authorization") ?? "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
    // Parent operations still require a real Supabase Auth session.
    if (["issue_device", "revoke_device", "list_devices", "grant_bonus_points"].includes(action)) {
      if (!bearer) return json({ error: "Unauthorized" }, 401);
      const parentClient = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: authData, error: authError } = await parentClient.auth.getUser(bearer);
      if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);
      const userId = authData.user.id;

      if (action === "grant_bonus_points") {
        const childId = String(body.child_id ?? "");
        const points = Number(body.points);
        const reason = String(body.reason ?? "").trim();
        if (!["SB", "SJ"].includes(childId)) return json({ error: "아이를 선택해 주세요." }, 400);
        if (!Number.isInteger(points) || points < 1 || points > 100) return json({ error: "추가 포인트는 1~100점 사이로 입력해 주세요." }, 400);
        if (!reason || reason.length > 160) return json({ error: "지급 사유는 1~160자로 입력해 주세요." }, 400);
        const { data, error } = await admin.rpc("apply_bonus_points", {
          p_user_id: userId,
          p_child_id: childId,
          p_points: points,
          p_reason: reason,
        });
        if (error) {
          console.error("manual bonus point grant failed:", error.message);
          return json({ error: "추가 포인트를 지급하지 못했습니다." }, 400);
        }
        const result = Array.isArray(data) ? data[0] : data;
        return json({ award_id: result?.award_id ?? null, total_points: result?.total_points ?? null });
      }

      if (action === "issue_device") {
        const deviceName = String(body.device_name ?? "").trim().slice(0, 80);
        if (!deviceName) return json({ error: "기기 이름을 입력해 주세요." }, 400);
        const token = randomToken();
        const { data, error } = await admin.from("device_access").insert({
          user_id: userId,
          token_hash: await hashToken(token),
          device_name: deviceName,
          is_active: true,
        }).select("id,device_name,created_at").single();
        if (error) return json({ error: "기기 등록에 실패했습니다." }, 400);
        return json({ device: data, token });
      }

      if (action === "revoke_device") {
        const deviceId = String(body.device_id ?? "");
        if (!deviceId) return json({ error: "기기 정보가 필요합니다." }, 400);
        const { data, error } = await admin.from("device_access")
          .update({ is_active: false })
          .eq("id", deviceId).eq("user_id", userId)
          .select("id").maybeSingle();
        if (error) return json({ error: "기기 접근을 해제하지 못했습니다." }, 400);
        if (!data) return json({ error: "기기를 찾을 수 없습니다." }, 404);
        return json({ success: true });
      }

      const { data, error } = await admin.from("device_access")
        .select("id,device_name,is_active,created_at,last_used_at")
        .eq("user_id", userId).order("created_at", { ascending: false });
      if (error) return json({ error: "기기 목록을 불러오지 못했습니다." }, 400);
      return json({ devices: data ?? [] });
    }

    // Child operations are intentionally public for this family app.
    // Scope every child request to the owner's two configured child profiles.
    const publicOwnerId = "0418ba18-5628-4350-a9b7-3a9f3b70b102";

    if (action === "child_init") {
      const { data, error } = await admin.from("children")
        .select("id,display_name").eq("user_id", publicOwnerId)
        .in("id", ["SB", "SJ"]).order("id");
      if (error) return json({ error: "아이 목록을 불러오지 못했습니다." }, 400);
      return json({ children: data ?? [] });
    }

    const childId = String(body.child_id ?? "");
    if (!["SB", "SJ"].includes(childId)) return json({ error: "아이를 선택해 주세요." }, 400);
    const { data: child } = await admin.from("children")
      .select("id").eq("id", childId).eq("user_id", publicOwnerId).maybeSingle();
    if (!child) return json({ error: "아이 정보를 확인할 수 없습니다." }, 403);
    const userId = publicOwnerId;

    if (action === "child_rewards") {
      await evaluateRewardEvents(admin, userId, childId);
      await evaluateMonthlyCompletionReward(admin, userId, childId);

      // Keep previously awarded event badges in sync with the current event artwork and copy.
      const { data: existingEventAwards, error: existingAwardsError } = await admin.from("reward_event_awards")
        .select("event_id").eq("user_id", userId).eq("child_id", childId);
      if (existingAwardsError) console.error("event award lookup for sync failed:", existingAwardsError.message);
      const awardedEventIds = [...new Set((existingEventAwards ?? []).map((row: any) => row.event_id).filter(Boolean))];
      if (awardedEventIds.length) {
        const { data: currentEvents, error: currentEventsError } = await admin.from("reward_events")
          .select("id,reward_name,reward_image_path,reward_description")
          .eq("user_id", userId).in("id", awardedEventIds);
        if (currentEventsError) console.error("current event lookup for badge sync failed:", currentEventsError.message);
        for (const event of currentEvents ?? []) {
          const { error: syncError } = await admin.from("reward_event_awards").update({
            reward_name: event.reward_name,
            reward_image_path: event.reward_image_path,
            reward_description: event.reward_description,
          }).eq("user_id", userId).eq("child_id", childId).eq("event_id", event.id);
          if (syncError) console.error("event badge sync failed:", syncError.message);
        }
      }

      const historyStart = subtractMonths(seoulDate(), 3);
      const [{ data: wallet }, { data: awards, error: awardsError }, { data: pointsHistory, error: historyError }, { data: milestonePointHistory, error: milestonePointError }, { data: bonusPointHistory, error: bonusPointHistoryError }, { data: milestones, error: milestoneError }, { data: monthlyAwards, error: monthlyAwardsError }, { data: monthlySetting, error: monthlySettingError }, { data: collections, error: collectionsError }] = await Promise.all([
        admin.from("reward_wallets").select("total_points").eq("user_id", userId).eq("child_id", childId).maybeSingle(),
        admin.from("reward_event_awards").select("id,awarded_at,reward_name,reward_emoji,reward_image_path,reward_description,collection_id,event:reward_events(title)")
          .eq("user_id", userId).eq("child_id", childId).order("awarded_at", { ascending: false }),
        admin.from("daily_reward_awards").select("id,reward_date,completion_rate,completed_count,total_count,points")
          .eq("user_id", userId).eq("child_id", childId).gte("reward_date", historyStart)
          .order("reward_date", { ascending: false }),
        admin.from("daily_reward_awards").select("reward_date,points")
          .eq("user_id", userId).eq("child_id", childId).order("reward_date", { ascending: true }),
        admin.from("bonus_point_awards").select("id,points,reason,created_at")
          .eq("user_id", userId).eq("child_id", childId).order("created_at", { ascending: true }),
        admin.from("reward_milestones").select("id,points_required,reward_name,reward_emoji,reward_image_path,is_active,sort_order,collection_id")
          .eq("user_id", userId).order("sort_order", { ascending: true }).order("points_required", { ascending: true }),
        admin.from("monthly_reward_awards").select("id,reward_month,completion_rate,completed_count,total_count,reward_name,reward_emoji,reward_description,reward_image_path,awarded_at,collection_id")
          .eq("user_id", userId).eq("child_id", childId).order("reward_month", { ascending: false }),
        admin.from("monthly_reward_settings").select("active_from,collection_id").eq("user_id", userId).maybeSingle(),
        admin.from("reward_collections").select("id,collection_type,name,is_active,sort_order").eq("user_id", userId).order("sort_order", { ascending: true }),
      ]);
      let runningPoints = 0;
      const milestoneUnlockDates = new Map<string, string>();
      const pointEntries = [
        ...(milestonePointHistory ?? []).map((row: any) => ({
          points: row.points,
          reward_date: row.reward_date,
          sort_at: row.reward_date + "T23:59:59.999Z",
        })),
        ...(bonusPointHistory ?? []).map((row: any) => ({
          points: row.points,
          reward_date: String(row.created_at).slice(0, 10),
          sort_at: row.created_at,
        })),
      ].sort((a: any, b: any) => a.sort_at.localeCompare(b.sort_at));
      for (const row of pointEntries) {
        const before = runningPoints;
        runningPoints += Number(row.points) || 0;
        for (const milestone of milestones ?? []) {
          if (milestone.is_active && !milestoneUnlockDates.has(milestone.id) && before < Number(milestone.points_required) && runningPoints >= Number(milestone.points_required)) {
            milestoneUnlockDates.set(milestone.id, row.reward_date);
          }
        }
      }
      const totalPoints = Number(wallet?.total_points ?? 0);
      const collectionMilestones = (milestones ?? []).map((item: any) => ({
        ...item,
        is_unlocked: Boolean(item.is_active) && Number(item.points_required) <= totalPoints,
        unlocked_at: item.is_active ? milestoneUnlockDates.get(item.id) ?? "" : "",
      }));
      if (awardsError || historyError || milestonePointError || bonusPointHistoryError || milestoneError || monthlyAwardsError || monthlySettingError || collectionsError) return json({ error: "보상 정보를 불러오지 못했습니다." }, 400);
      const recentBonusHistory = (bonusPointHistory ?? []).filter((row: any) => String(row.created_at).slice(0, 10) >= historyStart).reverse();
      return json({ total_points: totalPoints, event_awards: awards ?? [], points_history: pointsHistory ?? [], bonus_points_history: recentBonusHistory, milestones: collectionMilestones, monthly_awards: monthlyAwards ?? [], monthly_active_from: monthlySetting?.active_from ?? "", monthly_collection_id: monthlySetting?.collection_id ?? null, collections: collections ?? [] });
    }

    if (action === "child_today") {
      await settlePastDays(admin, userId, childId, seoulDate());
      const date = String(body.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);
      const { data, error } = await admin.from("schedule_occurrences")
        .select("id,original_date,scheduled_date,scheduled_time,scheduled_content,status,schedule:schedules(subject,activity_name,is_active)")
        .eq("user_id", userId).eq("child_id", childId)
        .lte("scheduled_date", date)
        .in("status", ["scheduled", "postponed", "completed", "skipped"])
        .order("scheduled_date").order("scheduled_time");
      if (error) return json({ error: "오늘의 할 일을 불러오지 못했습니다." }, 400);
      const visible = (data ?? []).filter((row) => {
        const schedule = Array.isArray(row.schedule) ? row.schedule[0] : row.schedule;
        return schedule?.is_active !== false || row.scheduled_date < date || !["scheduled", "postponed"].includes(row.status);
      });
      return json({ occurrences: visible });
    }

    if (action === "child_update_occurrence") {
      const occurrenceId = String(body.occurrence_id ?? "");
      const status = String(body.status ?? "");
      if (!occurrenceId || !["completed", "postponed", "skipped"].includes(status)) {
        return json({ error: "변경할 일정 상태가 올바르지 않습니다." }, 400);
      }
      const { data, error } = await admin.from("schedule_occurrences")
        .update({ status, updated_by: "child" })
        .eq("id", occurrenceId).eq("user_id", userId).eq("child_id", childId)
        .in("status", ["scheduled", "postponed"])
        .select("id,status").maybeSingle();
      if (error) return json({ error: "일정 상태를 변경하지 못했습니다." }, 400);
      if (!data) return json({ error: "변경할 수 있는 일정을 찾지 못했습니다." }, 404);
      const { data: occurrence } = await admin.from("schedule_occurrences").select("scheduled_date")
        .eq("id", occurrenceId).eq("user_id", userId).eq("child_id", childId).maybeSingle();
      if (occurrence?.scheduled_date) {
        await settleDailyReward(admin, userId, childId, occurrence.scheduled_date, false);
      }
      await evaluateRewardEvents(admin, userId, childId);
      return json({ occurrence: data });
    }

    if (action === "child_create_note") {
      const subject = String(body.subject ?? "").trim().slice(0, 80);
      const title = String(body.title ?? "").trim().slice(0, 120) || null;
      const content = String(body.content ?? "").trim();
      const sentenceCount = (content.match(/[.!?。！？]+/g) ?? []).length;
      if (!subject || sentenceCount < 3) {
        return json({ error: "과목을 입력하고 배운 내용을 세 문장 이상 작성해 주세요. 문장 끝에 문장부호를 붙여 주세요." }, 400);
      }
      const recordDate = String(body.record_date ?? new Date().toISOString().slice(0, 10));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(recordDate)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);
      const occurrenceId = body.occurrence_id ? String(body.occurrence_id) : null;
      const { data, error } = await admin.from("learning_notes").insert({
        user_id: userId,
        child_id: childId,
        occurrence_id: occurrenceId,
        record_date: recordDate,
        subject,
        title,
        content,
      }).select("id,record_date,subject,title,content,created_at").single();
      if (error) return json({ error: "배움 노트를 저장하지 못했습니다." }, 400);
      await evaluateRewardEvents(admin, userId, childId);
      return json({ note: data });
    }

    if (action === "child_update_note") {
      const noteId = String(body.note_id ?? "");
      const subject = String(body.subject ?? "").trim().slice(0, 80);
      const title = String(body.title ?? "").trim().slice(0, 120) || null;
      const content = String(body.content ?? "").trim();
      const sentenceCount = (content.match(/[.!?。！？]+/g) ?? []).length;
      if (!noteId || !subject || sentenceCount < 3) return json({ error: "과목을 입력하고 배운 내용을 세 문장 이상 작성해 주세요. 문장 끝에 문장부호를 붙여 주세요." }, 400);
      const { data, error } = await admin.from("learning_notes").update({ subject, title, content }).eq("id", noteId).eq("user_id", userId).eq("child_id", childId).select("id,record_date,subject,title,content,created_at").maybeSingle();
      if (error) return json({ error: "배움 노트를 수정하지 못했습니다." }, 400);
      if (!data) return json({ error: "수정할 배움 노트를 찾지 못했습니다." }, 404);
      await evaluateRewardEvents(admin, userId, childId);
      return json({ note: data });
    }
    if (action === "child_delete_note") {
      const noteId = String(body.note_id ?? "");
      if (!noteId) return json({ error: "삭제할 배움 노트 정보가 필요합니다." }, 400);
      const { data, error } = await admin.from("learning_notes").delete().eq("id", noteId).eq("user_id", userId).eq("child_id", childId).select("id").maybeSingle();
      if (error) return json({ error: "배움 노트를 삭제하지 못했습니다." }, 400);
      if (!data) return json({ error: "삭제할 배움 노트를 찾지 못했습니다." }, 404);
      return json({ success: true });
    }
    if (action === "child_week") {
      const weekStart = String(body.week_start ?? "");
      const weekEnd = String(body.week_end ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !/^\d{4}-\d{2}-\d{2}$/.test(weekEnd) || weekEnd < weekStart) {
        return json({ error: "주간 날짜 범위가 올바르지 않습니다." }, 400);
      }
      const { data, error } = await admin.from("schedule_occurrences")
        .select("id,original_date,scheduled_date,scheduled_time,scheduled_content,status,schedule:schedules(subject,activity_name,is_active)")
        .eq("user_id", userId).eq("child_id", childId)
        .gte("scheduled_date", weekStart).lte("scheduled_date", weekEnd)
        .in("status", ["scheduled", "postponed", "completed", "skipped"])
        .order("scheduled_date").order("scheduled_time");
      if (error) return json({ error: "이번 주 일정을 불러오지 못했습니다." }, 400);
      const todayParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      }).formatToParts(new Date());
      const todayMap = Object.fromEntries(todayParts.map((part) => [part.type, part.value]));
      const todayInSeoul = `${todayMap.year}-${todayMap.month}-${todayMap.day}`;
      const visible = (data ?? []).filter((row) => {
        const schedule = Array.isArray(row.schedule) ? row.schedule[0] : row.schedule;
        return schedule?.is_active !== false || row.scheduled_date < todayInSeoul || !["scheduled", "postponed"].includes(row.status);
      });
      return json({ occurrences: visible });
    }

    if (action === "child_notes") {
      const weekStart = String(body.week_start ?? body.date ?? new Date().toISOString().slice(0, 10));
      const weekEnd = String(body.week_end ?? weekStart);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !/^\d{4}-\d{2}-\d{2}$/.test(weekEnd) || weekEnd < weekStart) {
        return json({ error: "배움 노트 날짜 범위가 올바르지 않습니다." }, 400);
      }
      const { data, error } = await admin.from("learning_notes")
        .select("id,record_date,subject,title,content,created_at")
        .eq("user_id", userId).eq("child_id", childId)
        .gte("record_date", weekStart).lte("record_date", weekEnd)
        .order("created_at", { ascending: false });
      if (error) return json({ error: "배움 노트를 불러오지 못했습니다." }, 400);
      return json({ notes: data ?? [] });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("kids-device-api error:", error instanceof Error ? error.stack : String(error));
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
