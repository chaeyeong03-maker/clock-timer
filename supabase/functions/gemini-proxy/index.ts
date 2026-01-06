import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type GeminiMessage = {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
};

type GeminiRequest = {
  messages: GeminiMessage[];
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
  from?: string;
  to?: string;
  subjectId?: string;
};

async function requireUser(request: Request) {
  const authHeader = request.headers.get('authorization') ?? '';
  if (!authHeader) {
    return { error: 'Missing authorization header.' };
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return { error: 'Supabase environment is not configured.' };
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: authHeader,
      },
    },
    auth: {
      persistSession: false,
    },
  });

  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    return { error: 'Unauthorized.' };
  }

  return { user: data.user, supabase };
}

function formatMinutesDiff(spentSeconds: number, plannedMinutes: number) {
  const diffMinutes = spentSeconds / 60 - plannedMinutes;
  const sign = diffMinutes >= 0 ? '+' : '';
  return `${sign}${diffMinutes.toFixed(1)}분`;
}

function timeStatusLabel(spentSeconds: number, plannedMinutes: number) {
  const diffMinutes = spentSeconds / 60 - plannedMinutes;
  const epsilon = 0.01;
  if (diffMinutes < -epsilon) return 'ahead'; // 계획보다 빨리 끝냄
  if (diffMinutes > epsilon) return 'overrun'; // 시간을 초과함
  return 'on-plan'; // 계획 시간과 거의 동일
}

Deno.serve(async request => {
  try {
    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authResult = await requireUser(request);
    if ('error' in authResult) {
      return new Response(JSON.stringify({ error: authResult.error }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiApiKey) {
      return new Response(JSON.stringify({ error: 'Gemini API key not configured.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let payload: GeminiRequest;
    try {
      payload = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

  if (!payload?.messages?.length) {
    return new Response(JSON.stringify({ error: 'messages array is required.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

    // Build record summary from Supabase for the authenticated user
    async function buildRecordSummary() {
      const { supabase: authedClient, user } = authResult as { supabase: ReturnType<typeof createClient>; user: any };
      const now = new Date();
      const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const fromIso = payload.from ?? defaultFrom.toISOString();
      const toIso = payload.to ?? now.toISOString();

      let query = authedClient
        .from('exam_records')
        .select('id, subject_label, subject_id, started_at, finished_at, planned_minutes, spent_seconds, status, note')
        .gte('started_at', fromIso)
        .lte('finished_at', toIso)
        .order('started_at', { ascending: false })
        .limit(30);

      if (payload.subjectId) {
        query = query.eq('subject_id', payload.subjectId);
      }

      const { data: records, error: recError } = await query;
      if (recError) {
        console.error('Record fetch error', recError);
        return '기록 요약을 불러오지 못했습니다.';
      }
      if (!records || !records.length) {
        return '해당 기간/과목에 기록이 없습니다.';
      }

      const total = records.length;
      const completed = records.filter(r => r.status === 'completed').length;
      const stopped = total - completed;
      const avgDiff =
        records.reduce((sum, r) => sum + (r.spent_seconds / 60 - r.planned_minutes), 0) / Math.max(1, total);

      const recentLines = records.slice(0, 5).map(r => {
        const diff = formatMinutesDiff(r.spent_seconds, r.planned_minutes);
        const timeStatus = timeStatusLabel(r.spent_seconds, r.planned_minutes);
        const note = r.note ? ` | note: ${r.note}` : '';
        return `${r.subject_label} | ${timeStatus} | 계획 ${r.planned_minutes}분 / 실제 ${(r.spent_seconds / 60).toFixed(
          1,
        )}분 | ${diff}${note}`;
      });

      return [
        `[기록 요약] 기간: ${fromIso} ~ ${toIso}${payload.subjectId ? ` | 과목ID: ${payload.subjectId}` : ''}`,
        `총 ${total}건 (완료 ${completed} / 중단 ${stopped}), 평균 초과/미달: ${avgDiff >= 0 ? '+' : ''}${avgDiff.toFixed(
          1,
        )}분`,
        `최근 ${Math.min(5, total)}건:`,
        ...recentLines,
      ].join('\n');
    }

    const recordSummaryText = await buildRecordSummary();
    const recordSummaryMessage: GeminiMessage = { role: 'user', parts: [{ text: recordSummaryText }] };

    // Default to latest preview flash model.
    const model = payload.model ?? 'gemini-3-flash-preview';
    const geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [recordSummaryMessage, ...payload.messages],
          generationConfig: {
            // 넉넉한 출력 길이로 설정해 답변이 중간에 끊기는 것을 방지
            maxOutputTokens: payload.maxOutputTokens ?? 4096,
            temperature: payload.temperature ?? 0.6,
            topP: payload.topP ?? 0.9,
            topK: payload.topK ?? 40,
          },
        }),
      },
    );

    if (!geminiResponse.ok) {
      const errorText = await geminiResponse.text();
      console.error('Gemini request failed', {
        status: geminiResponse.status,
        statusText: geminiResponse.statusText,
        detail: errorText,
      });
      return new Response(
        JSON.stringify({
          error: 'Gemini request failed.',
          status: geminiResponse.status,
          statusText: geminiResponse.statusText,
          detail: errorText,
        }),
        {
          status: geminiResponse.status || 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const data = await geminiResponse.json();
    const candidates = data?.candidates ?? [];
    if (!Array.isArray(candidates) || candidates.length === 0) {
      console.error('Gemini returned no candidates', { data });
      return new Response(
        JSON.stringify({
          error: 'Gemini returned no candidates.',
          detail: data,
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const text =
      candidates[0]?.content?.parts?.map((p: { text: string }) => p.text).join('') ??
      candidates[0]?.content?.parts?.[0]?.text ??
      '';

    return new Response(JSON.stringify({ text, raw: data }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Unhandled error', { message });
    return new Response(JSON.stringify({ error: 'Unhandled error', detail: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
