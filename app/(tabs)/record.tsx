import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useEffect, useMemo, useState } from 'react';

import { useRecords } from '@/context/RecordsContext';
import { requestCoachingChat, type GeminiMessage } from '@/lib/gemini';
import {
  addChatMessage,
  createChatSession,
  endChatSession,
  fetchBookmarks,
  fetchRecentSessions,
  fetchSessionMessages,
  toggleBookmark,
  type ChatSession,
} from '@/lib/chat';

dayjs.extend(relativeTime);

const formatDiff = (diffMinutes: number) => `${diffMinutes >= 0 ? '+' : ''}${diffMinutes.toFixed(1)}분`;

type ChatItem = {
  id?: string;
  role: 'user' | 'model';
  text: string;
  createdAt?: string;
};

const timeStatusLabel = (spentSeconds: number, plannedMinutes: number) => {
  const diffMinutes = spentSeconds / 60 - plannedMinutes;
  const epsilon = 0.01;
  if (diffMinutes < -epsilon) return 'ahead';
  if (diffMinutes > epsilon) return 'overrun';
  return 'on-plan';
};

const timeStatusStyle = (status: string) => {
  if (status === 'ahead') return styles.statusAhead;
  if (status === 'overrun') return styles.statusOverrun;
  return styles.statusOnPlan;
};

const formatSessionLabel = (session: ChatSession, fallbackIndex: number) => {
  const d = new Date(session.started_at);
  const date = d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
  const time = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return session.subject_id ? `${date} ${time} · ${session.subject_id.slice(0, 4)}…` : `${date} ${time} · ${fallbackIndex}`;
};

export default function RecordScreen() {
  const { records, error } = useRecords();
  const [chatMessages, setChatMessages] = useState<ChatItem[]>([
    { role: 'model', text: '기록 코칭 챗봇입니다. 기간/과목을 적어주세요.' },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatVisible, setChatVisible] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [showBookmarksOnly, setShowBookmarksOnly] = useState(false);

  const geminiHistory: GeminiMessage[] = useMemo(
    () => chatMessages.map(m => ({ role: m.role, parts: [{ text: m.text }] })),
    [chatMessages],
  );

  const renderChatText = (value: string) => {
    const segments = value.split(/(\*\*[^*]+\*\*)/g);
    return segments.map((seg, idx) => {
      const isBold = seg.startsWith('**') && seg.endsWith('**') && seg.length > 4;
      if (isBold) {
        const content = seg.slice(2, -2);
        return (
          <Text key={idx} style={styles.chatTextBold}>
            {content}
          </Text>
        );
      }
      return <Text key={idx}>{seg}</Text>;
    });
  };

  const handleToggleBookmark = async (messageId: string) => {
    if (!sessionId) return;
    try {
      const nowBookmarked = await toggleBookmark(sessionId, messageId);
      setBookmarkedIds(prev => {
        const next = new Set(prev);
        if (nowBookmarked) {
          next.add(messageId);
        } else {
          next.delete(messageId);
        }
        return next;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '북마크 처리에 실패했습니다.';
      setChatError(msg);
    }
  };

  const refreshSessions = async () => {
    try {
      setSessionsLoading(true);
      const data = await fetchRecentSessions(8);
      setSessions(data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '세션 목록을 불러오지 못했습니다.';
      setChatError(msg);
    } finally {
      setSessionsLoading(false);
    }
  };

  const loadSessionMessages = async (id: string) => {
    try {
      const rows = await fetchSessionMessages(id);
      const items: ChatItem[] = rows.map(r => ({
        id: r.id,
        role: r.role,
        text: r.text,
        createdAt: r.created_at,
      }));
      setChatMessages(items.length ? items : [{ role: 'model', text: '기록 코칭 챗봇입니다. 기간/과목을 적어주세요.' }]);
      const bm = await fetchBookmarks(id);
      setBookmarkedIds(bm);
      setSessionId(id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '세션 로드에 실패했습니다.';
      setChatError(msg);
    }
  };

  const startNewSession = async () => {
    try {
      const session = await createChatSession({});
      setSessionId(session.id);
      setChatMessages([{ role: 'model', text: '기록 코칭 챗봇입니다. 기간/과목을 적어주세요.' }]);
      setBookmarkedIds(new Set());
    } catch (e) {
      const msg = e instanceof Error ? e.message : '새 세션 생성에 실패했습니다.';
      setChatError(msg);
    }
  };

  useEffect(() => {
    if (chatVisible) {
      void refreshSessions();
      if (!sessionId) {
        void startNewSession();
      }
    } else if (sessionId) {
      void endChatSession(sessionId).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatVisible]);

  const handleSendChat = async () => {
    const prompt = chatInput.trim();
    if (!prompt) return;
    const userMsg: ChatItem = { role: 'user', text: prompt };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setChatLoading(true);
    setChatError(null);
    let activeSession = sessionId;
    if (!activeSession) {
      try {
        const created = await createChatSession({});
        activeSession = created.id;
        setSessionId(created.id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : '세션을 만들지 못했습니다.';
        setChatError(msg);
        setChatLoading(false);
        return;
      }
    }
    try {
      const savedUser = await addChatMessage(activeSession, 'user', prompt);
      setChatMessages(prev =>
        prev.map((m, idx) => (idx === prev.length - 1 ? { ...userMsg, id: savedUser.id, createdAt: savedUser.created_at } : m)),
      );

      const res = await requestCoachingChat({ messages: [...geminiHistory, { role: 'user', parts: [{ text: prompt }] }] });
      const answer = res?.text?.trim() || '응답이 없습니다.';
      const botMsg: ChatItem = { role: 'model', text: answer };
      const savedBot = await addChatMessage(activeSession, 'model', answer);
      setChatMessages(prev => [...prev, { ...botMsg, id: savedBot.id, createdAt: savedBot.created_at }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '요청 중 오류가 발생했습니다.';
      setChatError(msg);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <View style={styles.page}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>시험 기록</Text>
        {error ? (
          <Text style={styles.warning}>
            저장/불러오기 연결에 문제가 있습니다. Supabase 설정을 확인하세요. ({error})
          </Text>
        ) : null}
        {records.length === 0 ? (
          <Text style={styles.empty}>아직 기록이 없습니다. Home에서 시험을 시작해 보세요.</Text>
        ) : (
          records.map(record => {
            const summaryDiffMinutes = record.stageResults?.reduce(
              (sum, stage) => sum + (stage.actualSeconds / 60 - stage.plannedMinutes),
              0,
            );
            const statusLabel = timeStatusLabel(record.spentSeconds, record.plannedMinutes);
            return (
              <View key={record.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.subject}>{record.subject}</Text>
                  <Text style={[styles.status, timeStatusStyle(statusLabel)]}>{statusLabel}</Text>
                </View>

                {record.stageResults?.length ? (
                  <View style={styles.summaryRow}>
                    <View style={styles.summaryBadge}>
                      <Text style={styles.summaryLabel}>총 초과/미달</Text>
                      <Text
                        style={[
                          styles.summaryValue,
                          (summaryDiffMinutes ?? 0) >= 0 ? styles.diffOver : styles.diffUnder,
                        ]}>
                        {formatDiff(summaryDiffMinutes ?? 0)}
                      </Text>
                    </View>
                    <View style={styles.summaryBadge}>
                      <Text style={styles.summaryLabel}>구간 수</Text>
                      <Text style={styles.summaryValue}>{record.stageResults.length}개</Text>
                    </View>
                  </View>
                ) : null}

                <Text style={styles.details}>
                  시작 {dayjs(record.startedAt).format('HH:mm')} · 종료 {dayjs(record.finishedAt).format('HH:mm')}
                </Text>
                <Text style={styles.meta}>
                  계획 {record.plannedMinutes}분· 실제 {(record.spentSeconds / 60).toFixed(1)}분
                </Text>

                {record.stageResults?.length ? (
                  <View style={styles.stageList}>
                    {record.stageResults.map(stage => {
                      const actualMinutes = stage.actualSeconds / 60;
                      const diff = actualMinutes - stage.plannedMinutes;
                      const ratio = stage.plannedMinutes > 0 ? actualMinutes / stage.plannedMinutes : 0;
                      const actualPercent = Math.min(ratio, 1) * 100;
                      const overflowPercent = ratio > 1 ? Math.min(ratio - 1, 1) * 100 : 0;
                      return (
                        <View key={stage.id} style={styles.stageRow}>
                          <Text style={styles.stageLabel}>{stage.label}</Text>
                          <View style={styles.stageBar}>
                            <View
                              style={[
                                styles.stageActualFill,
                                {
                                  width: `${actualPercent}%`,
                                  backgroundColor: diff <= 0 ? '#22c55e' : '#c44536',
                                },
                              ]}
                            />
                            {overflowPercent > 0 ? (
                              <View style={[styles.stageOverflowFill, { width: `${overflowPercent}%` }]} />
                            ) : null}
                          </View>
                          <Text style={styles.stageDetail}>
                            계획 {stage.plannedMinutes}분· 실제 {actualMinutes.toFixed(1)}분(
                            <Text style={diff >= 0 ? styles.diffOver : styles.diffUnder}>{formatDiff(diff)}</Text>)
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {record.note ? <Text style={styles.note}>{record.note}</Text> : null}
              </View>
            );
          })
        )}
      </ScrollView>

      <Pressable style={styles.chatFab} onPress={() => setChatVisible(true)} hitSlop={12}>
        <Text style={styles.chatFabLabel}>챗봇</Text>
      </Pressable>

      <Modal transparent visible={chatVisible} animationType="slide" onRequestClose={() => setChatVisible(false)}>
        <Pressable style={styles.chatModalBackdrop} onPress={() => setChatVisible(false)}>
          <Pressable style={styles.chatModalCard} onPress={e => e.stopPropagation()}>
            <View style={styles.chatModalHeader}>
              <Text style={styles.chatTitle}>기록 코칭 챗봇</Text>
              <Pressable onPress={() => setChatVisible(false)} hitSlop={10}>
                <Text style={styles.closeText}>닫기</Text>
              </Pressable>
            </View>
            <View style={styles.sessionActions}>
              <Pressable style={[styles.sessionButton, styles.sessionButtonPrimary]} onPress={startNewSession}>
                <Text style={[styles.sessionButtonText, styles.sessionButtonTextPrimary]}>새로운 채팅</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.sessionButton,
                  styles.sessionButtonPrimary,
                  showBookmarksOnly && styles.sessionButtonInactive,
                ]}
                onPress={() => setShowBookmarksOnly(prev => !prev)}>
                <Text
                  style={[
                    styles.sessionButtonText,
                    styles.sessionButtonTextPrimary,
                    showBookmarksOnly && styles.sessionButtonTextInactive,
                  ]}>
                  ☆
                </Text>
              </Pressable>
            </View>
            {sessions.length ? (
              <View style={styles.sessionList}>
                {sessions.map((s, idx) => (
                  <Pressable
                    key={s.id}
                    style={[styles.sessionChip, s.id === sessionId && styles.sessionChipActive]}
                    onPress={() => loadSessionMessages(s.id)}>
                    <Text style={styles.sessionChipText} numberOfLines={1}>
                      {formatSessionLabel(s, idx + 1)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <ScrollView
              style={styles.chatLog}
              contentContainerStyle={styles.chatLogContent}
              showsVerticalScrollIndicator
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled">
              {chatMessages
                .filter(m => (showBookmarksOnly ? (m.id ? bookmarkedIds.has(m.id) : false) : true))
                .map((m, idx) => (
                  <View
                    key={idx}
                    style={[styles.chatItem, m.role === 'user' ? styles.chatItemUser : styles.chatItemBot]}>
                    <View style={[styles.chatBubble, m.role === 'user' ? styles.chatBubbleUser : styles.chatBubbleBot]}>
                      <Text style={m.role === 'user' ? styles.chatTextUser : styles.chatTextBot}>{renderChatText(m.text)}</Text>
                    </View>
                    {m.id ? (
                      <Pressable onPress={() => handleToggleBookmark(m.id!)} hitSlop={8} style={styles.bookmarkRow}>
                        <Text style={styles.bookmarkIcon}>{bookmarkedIds.has(m.id) ? '★' : '☆'}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              {chatLoading ? (
                <View style={[styles.chatBubble, styles.chatBubbleBot]}>
                  <ActivityIndicator size="small" color="#0f172a" />
                </View>
              ) : null}
            </ScrollView>
            {chatError ? <Text style={styles.chatError}>{chatError}</Text> : null}
            <View style={styles.chatInputRow}>
              <TextInput
                style={styles.chatInput}
                value={chatInput}
                onChangeText={setChatInput}
                placeholder="분석 요청을 적어주세요 (예: 지난주 수학 기록 코칭)"
                multiline
              />
              <Pressable
                style={[styles.chatSendButton, chatLoading && styles.buttonDisabled]}
                onPress={handleSendChat}
                disabled={chatLoading}>
                <Text style={styles.chatSendText}>{chatLoading ? '...' : '보내기'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  scroll: {
    flex: 1,
    backgroundColor: '#eef1f7',
  },
  container: {
    padding: 20,
    gap: 14,
    backgroundColor: '#eef1f7',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 4,
    color: '#0f172a',
  },
  empty: {
    color: '#5f6679',
  },
  warning: {
    color: '#b45309',
    backgroundColor: '#fffbeb',
    borderColor: '#f59e0b',
    borderWidth: 1,
    padding: 10,
    borderRadius: 12,
    marginBottom: 8,
    fontSize: 12,
    lineHeight: 16,
  },
  card: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#fff',
    shadowColor: '#0f172a',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  subject: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
  },
  status: {
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    color: '#fff',
  },
  statusAhead: {
    backgroundColor: '#22c55e',
  },
  statusOverrun: {
    backgroundColor: '#c44536',
  },
  statusOnPlan: {
    backgroundColor: '#1f2937',
  },
  details: {
    color: '#4c5366',
  },
  meta: {
    color: '#71788b',
    marginTop: 4,
  },
  stageList: {
    marginTop: 10,
    gap: 8,
  },
  stageRow: {
    gap: 4,
  },
  stageLabel: {
    fontWeight: '800',
    color: '#111d4a',
  },
  stageDetail: {
    color: '#4c5366',
  },
  stageBar: {
    position: 'relative',
    height: 10,
    borderRadius: 6,
    backgroundColor: '#e2e6f1',
    overflow: 'hidden',
  },
  stageActualFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  stageOverflowFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '100%',
    backgroundColor: '#ef4444',
  },
  diffOver: {
    color: '#c44536',
    fontWeight: '800',
  },
  diffUnder: {
    color: '#1e9e61',
    fontWeight: '800',
  },
  note: {
    marginTop: 10,
    color: '#222',
    lineHeight: 20,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 8,
  },
  summaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#f2f4fa',
  },
  summaryLabel: {
    color: '#5f6679',
    fontSize: 12,
    fontWeight: '700',
  },
  summaryValue: {
    fontWeight: '800',
    fontSize: 14,
    color: '#0f172a',
  },
  chatFab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    backgroundColor: '#111d4a',
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 12,
    shadowColor: '#0f172a',
    shadowOpacity: 0.16,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 16,
    elevation: 5,
  },
  chatFabLabel: {
    color: '#fff',
    fontWeight: '800',
  },
  chatModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  chatModalCard: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '95%',
    flex: 1,
    alignSelf: 'stretch',
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  chatModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  chatTitle: {
    fontWeight: '800',
    color: '#0f172a',
    fontSize: 16,
  },
  closeText: {
    color: '#111d4a',
    fontWeight: '700',
  },
  chatLog: {
    flex: 1,
    minHeight: 220,
  },
  chatLogContent: {
    gap: 8,
    paddingVertical: 8,
    paddingBottom: 80,
  },
  chatItem: {
    maxWidth: '100%',
    gap: 2,
  },
  chatItemUser: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  chatItemBot: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  chatBubble: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexShrink: 1,
  },
  chatBubbleUser: {
    backgroundColor: '#e8edfb',
    alignSelf: 'flex-end',
  },
  chatBubbleBot: {
    backgroundColor: '#f4f6fb',
  },
  chatTextUser: {
    color: '#0f172a',
    fontWeight: '700',
  },
  chatTextBot: {
    color: '#1f2937',
  },
  chatTextBold: {
    fontWeight: '800',
  },
  bookmarkRow: {
    marginTop: 2,
    alignSelf: 'flex-end',
  },
  bookmarkIcon: {
    fontSize: 15,
    color: '#c44536',
  },
  chatInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-end',
  },
  chatInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    borderWidth: 1,
    borderColor: '#d6dbe6',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#fff',
  },
  chatSendButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#111d4a',
  },
  chatSendText: {
    color: '#fff',
    fontWeight: '800',
  },
  chatError: {
    color: '#c44536',
    fontSize: 12,
  },
  sessionActions: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  sessionButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: '#f2f4fa',
  },
  sessionButtonPrimary: {
    backgroundColor: '#111d4a',
  },
  sessionButtonInactive: {
    backgroundColor: '#f2f4fa',
  },
  sessionButtonText: {
    color: '#0f172a',
    fontWeight: '700',
    fontSize: 11,
  },
  sessionButtonTextPrimary: {
    color: '#fff',
  },
  sessionButtonTextInactive: {
    color: '#0f172a',
  },
  sessionList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 6,
  },
  sessionChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#f2f4fa',
  },
  sessionChipActive: {
    backgroundColor: '#111d4a',
  },
  sessionChipText: {
    color: '#0f172a',
    fontWeight: '700',
    maxWidth: 120,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
