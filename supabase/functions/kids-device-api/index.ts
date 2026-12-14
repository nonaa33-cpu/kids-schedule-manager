import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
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
    if (!bearer) return json({ error: "Unauthorized" }, 401);

    // Parent operations require a real Supabase Auth session.
    if (["issue_device", "revoke_device", "list_devices"].includes(action)) {
      const parentClient = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: authData, error: authError } = await parentClient.auth.getUser(bearer);
      if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);
      const userId = authData.user.id;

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

    // Child operations authenticate with a high-entropy device token.
    const tokenHash = await hashToken(bearer);
    const { data: device, error: deviceError } = await admin.from("device_access")
      .select("id,user_id,is_active")
      .eq("token_hash", tokenHash).eq("is_active", true).maybeSingle();
    if (deviceError || !device) return json({ error: "기기 인증에 실패했습니다." }, 401);
    await admin.from("device_access").update({ last_used_at: new Date().toISOString() })
      .eq("id", device.id);

    const userId = device.user_id;

    if (action === "child_init") {
      const { data, error } = await admin.from("children")
        .select("id,display_name").eq("user_id", userId).order("id");
      if (error) return json({ error: "아이 목록을 불러오지 못했습니다." }, 400);
      return json({ children: data ?? [] });
    }

    const childId = String(body.child_id ?? "");
    if (!["SB", "SJ"].includes(childId)) return json({ error: "아이를 선택해 주세요." }, 400);
    const { data: child } = await admin.from("children")
      .select("id").eq("id", childId).eq("user_id", userId).maybeSingle();
    if (!child) return json({ error: "아이 정보를 확인할 수 없습니다." }, 403);

    if (action === "child_today") {
      const date = String(body.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);
      const { data, error } = await admin.from("schedule_occurrences")
        .select("id,original_date,scheduled_date,scheduled_time,scheduled_content,status,schedule:schedules(subject)")
        .eq("user_id", userId).eq("child_id", childId)
        .lte("scheduled_date", date)
        .in("status", ["scheduled", "postponed"])
        .order("scheduled_date").order("scheduled_time");
      if (error) return json({ error: "오늘의 할 일을 불러오지 못했습니다." }, 400);
      return json({ occurrences: data ?? [] });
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
      return json({ occurrence: data });
    }

    if (action === "child_create_note") {
      const subject = String(body.subject ?? "").trim().slice(0, 80);
      const title = String(body.title ?? "").trim().slice(0, 120) || null;
      const content = String(body.content ?? "").trim();
      const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
      if (!subject || lines.length < 3) {
        return json({ error: "과목을 입력하고 배운 내용을 세 줄 이상 작성해 주세요." }, 400);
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
      return json({ note: data });
    }

    if (action === "child_notes") {
      const date = String(body.date ?? new Date().toISOString().slice(0, 10));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);
      const { data, error } = await admin.from("learning_notes")
        .select("id,record_date,subject,title,content,created_at")
        .eq("user_id", userId).eq("child_id", childId).eq("record_date", date)
        .order("created_at", { ascending: false });
      if (error) return json({ error: "배움 노트를 불러오지 못했습니다." }, 400);
      return json({ notes: data ?? [] });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (_error) {
    return json({ error: "요청을 처리하지 못했습니다." }, 400);
  }
});
