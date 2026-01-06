import { supabase } from '@/lib/supabase';

export type ChatSession = {
  id: string;
  subject_id: string | null;
  started_at: string;
  ended_at: string | null;
  filters: Record<string, unknown> | null;
};

export type ChatMessageRow = {
  id: string;
  session_id: string;
  role: 'user' | 'model';
  text: string;
  created_at: string;
};

export async function createChatSession(params: { subjectId?: string | null; filters?: Record<string, unknown> }) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user?.id) {
    throw userError ?? new Error('사용자 정보를 불러오지 못했습니다.');
  }

  const { data, error } = await supabase
    .from('chat_sessions')
    .insert({
      user_id: userData.user.id,
      subject_id: params.subjectId ?? null,
      filters: params.filters ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as ChatSession;
}

export async function endChatSession(sessionId: string) {
  const { error } = await supabase.from('chat_sessions').update({ ended_at: new Date().toISOString() }).eq('id', sessionId);
  if (error) throw error;
}

export async function addChatMessage(sessionId: string, role: 'user' | 'model', text: string) {
  const { data, error } = await supabase
    .from('chat_messages')
    .insert({ session_id: sessionId, role, text })
    .select('*')
    .single();
  if (error) throw error;
  return data as ChatMessageRow;
}

export async function fetchSessionMessages(sessionId: string) {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ChatMessageRow[];
}

export async function fetchRecentSessions(limit = 5) {
  const { data, error } = await supabase
    .from('chat_sessions')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as ChatSession[];
}

export async function toggleBookmark(sessionId: string, messageId: string) {
  const { data: existing, error: fetchError } = await supabase
    .from('chat_bookmarks')
    .select('id')
    .eq('session_id', sessionId)
    .eq('message_id', messageId)
    .maybeSingle();
  if (fetchError) throw fetchError;

  if (existing?.id) {
    const { error } = await supabase.from('chat_bookmarks').delete().eq('id', existing.id);
    if (error) throw error;
    return false;
  }
  const { error } = await supabase.from('chat_bookmarks').insert({ session_id: sessionId, message_id: messageId });
  if (error) throw error;
  return true;
}

export async function fetchBookmarks(sessionId: string) {
  const { data, error } = await supabase.from('chat_bookmarks').select('message_id').eq('session_id', sessionId);
  if (error) throw error;
  return new Set((data ?? []).map(row => row.message_id as string));
}
