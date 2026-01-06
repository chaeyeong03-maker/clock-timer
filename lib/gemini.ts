import { supabase } from '@/lib/supabase';

export type GeminiMessage = {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
};

export type GeminiRequest = {
  messages: GeminiMessage[];
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
  // Optional filters for server-side record summarization
  from?: string; // ISO string
  to?: string; // ISO string
  subjectId?: string;
};

export async function requestCoachingChat(payload: GeminiRequest) {
  const { data: session } = await supabase.auth.getSession();
  const accessToken = session?.session?.access_token;
  if (!accessToken) {
    throw new Error('로그인이 필요합니다. 다시 로그인 후 시도해주세요.');
  }

  const systemInstruction: GeminiMessage = {
    role: 'user',
    parts: [
      {
        text: [
          '너는 "모의시험 전략 코칭 전문가"다. 목표는 사용자가 계획한 전략에 맞춰 모의시험을 치르고 실전 퍼포먼스를 높이도록 돕는 것이다.',
          '첫 응답에서는 반드시 아래 2단계를 포함하라:',
          '1) 사용자가 지정한 기간/과목에 해당하는 모의시험 기록만 요약(전략 준수 여부, 초과/미달, 완료율 등 핵심 지표 포함)',
          '2) 위 기록을 기반으로 실전 전략 개선 포인트 3가지 추천(전략 순서/시간 배분/페이스 관리/체력·멘탈 관리 등 모의시험 맥락에 맞춘 제안)',
          '시간 해석 가이드: 계획보다 길면 시간 초과 리스크를 짚고, 계획보다 짧으면 "시간을 벌었다"는 장점과 함께 대가(지문을 덜 꼼꼼히 읽었을 가능성, 실수/오답 위험)를 균형 있게 언급하라. 미달=무조건 나쁨 이라는 표현은 피한다.',
          '응답 형식: 각 섹션은 소제목을 **굵게** 표기하고, 다음 줄에 들여쓰기(스페이스 2칸 이상) 후 내용을 이어서 적는다. 예시) **요약**\\n  내용...',
          '모든 응답에서 ** 표시로 소제목을 굵게 표시하고, 본문은 들여쓰기한 문단으로 작성하라.',
          '톤 & 어휘: 실제 학습 전략 코치처럼 자연스럽고 간결하게, 일상적인 한국어로 말하라. 과도하게 형식적이거나 AI스러운 표현을 피하고, 짧은 문장과 친근한 조언을 사용하라.',
          '실전 전략 개선 포인트 3가지를 제시할 때, 각 포인트의 중심 문장은 **굵게** 표시하라.',
          '첫 응답 이후 대화는 자유롭게 이어가되, 전문적인 톤을 유지하라.',
        ].join('\n'),
      },
    ],
  };

  const { data, error } = await supabase.functions.invoke('gemini-proxy', {
    body: {
      ...payload,
      messages: [systemInstruction, ...payload.messages],
    },
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (error) {
    const detail =
      (error as any)?.context?.body ??
      (error as any)?.context ??
      (error as any)?.message ??
      'Unknown error from Edge Function';
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }

  return data as { text: string; raw?: unknown };
}
