import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { useRouter } from 'expo-router';

import { useAuth } from '@/context/AuthContext';
import { StageResult, useRecords } from '@/context/RecordsContext';
import { SubjectInfo, StrategyBlock, useSubjects } from '@/context/SubjectsContext';

const TITLE = '실전 시험 대비 타이머';
const SUBJECT_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#8b5cf6', '#f97316', '#0ea5e9', '#ec4899'];
const STRATEGY_COLORS = ['#f97316', '#6366f1', '#0ea5e9', '#22c55e', '#ec4899', '#facc15', '#ef4444'];

const CLOCK_SIZE = 260;
const CENTER = CLOCK_SIZE / 2;
const TIMELINE_WIDTH = 260;

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const polarToCartesian = (length: number, angleDeg: number) => {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: CENTER + length * Math.cos(rad),
    y: CENTER + length * Math.sin(rad),
  };
};

function buildStartDate(start: SubjectInfo['start']) {
  const d = new Date();
  d.setHours(start.hour, start.minute, 0, 0);
  return d;
}

function formatHHMM(d: Date) {
  const hh = `${d.getHours()}`.padStart(2, '0');
  const mm = `${d.getMinutes()}`.padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatRemaining(seconds: number) {
  const mm = Math.floor(seconds / 60);
  const ss = seconds % 60;
  return `${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
}

function clampInt(value: string, min: number, max: number) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return null;
  return Math.max(min, Math.min(max, parsed));
}

function ClockFace({ date, accent }: { date: Date | null; accent?: string }) {
  const displayDate = date ?? new Date();
  const hours = displayDate.getHours() % 12;
  const minutes = displayDate.getMinutes();
  const seconds = displayDate.getSeconds();

  const hourAngle = (hours + minutes / 60) * 30;
  const minuteAngle = (minutes + seconds / 60) * 6;
  const secondAngle = seconds * 6;

  const hourPos = polarToCartesian(CENTER - 88, hourAngle);
  const minutePos = polarToCartesian(CENTER - 52, minuteAngle);
  const secondPos = polarToCartesian(CENTER - 34, secondAngle);

  const ticks = useMemo(
    () =>
      Array.from({ length: 60 }, (_, idx) => {
        const isHour = idx % 5 === 0;
        const angle = idx * 6;
        return {
          id: idx,
          isHour,
          inner: polarToCartesian(CENTER - (isHour ? 20 : 14), angle),
          outer: polarToCartesian(CENTER - 6, angle),
        };
      }),
    [],
  );

  const numbers = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => {
        const value = idx + 1;
        const angle = value * 30;
        const pos = polarToCartesian(CENTER - 42, angle);
        return { value, x: pos.x, y: pos.y + 6 };
      }),
    [],
  );

  return (
    <View style={styles.clockWrap}>
      <Svg width={CLOCK_SIZE} height={CLOCK_SIZE}>
        <Circle cx={CENTER} cy={CENTER} r={CENTER - 4} stroke="#1a1f2d" strokeWidth={6} fill="#f8f2e4" />
        <Circle cx={CENTER} cy={CENTER} r={CENTER - 18} stroke="#d8ccb4" strokeWidth={2} fill="none" />
        {ticks.map(tick => (
          <Line
            key={tick.id}
            x1={tick.inner.x}
            y1={tick.inner.y}
            x2={tick.outer.x}
            y2={tick.outer.y}
            stroke={tick.isHour ? '#1a1f2d' : '#737987'}
            strokeWidth={tick.isHour ? 3 : 1}
            strokeLinecap="round"
          />
        ))}
        {numbers.map(n => (
          <SvgText
            key={n.value}
            x={n.x}
            y={n.y}
            fontSize={18}
            fontWeight="700"
            fill="#1a1f2d"
            textAnchor="middle">
            {n.value}
          </SvgText>
        ))}
        <Line x1={CENTER} y1={CENTER} x2={hourPos.x} y2={hourPos.y} stroke="#1a1f2d" strokeWidth={6} strokeLinecap="round" />
        <Line x1={CENTER} y1={CENTER} x2={minutePos.x} y2={minutePos.y} stroke="#1a1f2d" strokeWidth={4} strokeLinecap="round" />
        <Line
          x1={CENTER}
          y1={CENTER}
          x2={secondPos.x}
          y2={secondPos.y}
          stroke={accent ?? '#c44536'}
          strokeWidth={2}
          strokeLinecap="round"
        />
        <Circle cx={CENTER} cy={CENTER} r={5} fill={accent ?? '#c44536'} />
      </Svg>
    </View>
  );
}

export default function HomeScreen() {
  const { signOut } = useAuth();
  const { addRecord } = useRecords();
  const { subjects, loading: subjectsLoading, error: subjectsError, createSubject, setStrategy, updateSubject } =
    useSubjects();
  const router = useRouter();

  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(null);
  const activeSubject = useMemo(
    () => (activeSubjectId ? subjects.find(s => s.id === activeSubjectId) ?? null : subjects[0] ?? null),
    [subjects, activeSubjectId],
  );

  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [simulatedTime, setSimulatedTime] = useState<Date | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [sessionStart, setSessionStart] = useState<Date | null>(null);

  const [showSavePrompt, setShowSavePrompt] = useState(false);
  const [reflection, setReflection] = useState('');

  const [newSubject, setNewSubject] = useState({ label: '', hour: '', minute: '', duration: '' });

  const [strategyModalSubjectId, setStrategyModalSubjectId] = useState<string | null>(null);
  const strategyModalSubject = useMemo(
    () => (strategyModalSubjectId ? subjects.find(s => s.id === strategyModalSubjectId) ?? null : null),
    [strategyModalSubjectId, subjects],
  );
  const [strategyDraft, setStrategyDraft] = useState<StrategyBlock[]>([]);
  const [subjectEdit, setSubjectEdit] = useState({ label: '', hour: '', minute: '', duration: '' });

  const [currentStageIndex, setCurrentStageIndex] = useState<number | null>(null);
  const [stageStartRemaining, setStageStartRemaining] = useState<number | null>(null);
  const [completedStageResults, setCompletedStageResults] = useState<StageResult[]>([]);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!isRunning) return;
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      setRemainingSeconds(prev => Math.max(prev - 1, 0));
      setSimulatedTime(prev => (prev ? new Date(prev.getTime() + 1000) : prev));
    }, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
    };
  }, [isRunning]);

  useEffect(() => {
    if (!isRunning) return;
    if (remainingSeconds > 0) return;
    setIsRunning(false);
  }, [remainingSeconds, isRunning]);

  const resetStageProgress = () => {
    setCurrentStageIndex(null);
    setStageStartRemaining(null);
    setCompletedStageResults([]);
  };

  const applySubject = (subject: SubjectInfo) => {
    setIsRunning(false);
    resetStageProgress();
    setSessionStart(null);
    setRemainingSeconds(subject.durationMin * 60);
    setSimulatedTime(buildStartDate(subject.start));
  };

  const handleSelectSubject = (subjectId: string) => {
    const subject = subjects.find(s => s.id === subjectId);
    if (!subject) return;
    setActiveSubjectId(subjectId);
    applySubject(subject);
  };

  useEffect(() => {
    if (subjectsLoading) return;
    if (!subjects.length) return;
    if (activeSubjectId && subjects.some(s => s.id === activeSubjectId)) return;
    const nextId = subjects[0].id;
    setActiveSubjectId(nextId);
    applySubject(subjects[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectsLoading, subjects.length]);

  const handleAddSubject = () => {
    const label = newSubject.label.trim();
    const hour = clampInt(newSubject.hour, 0, 23);
    const minute = clampInt(newSubject.minute, 0, 59);
    const duration = clampInt(newSubject.duration, 1, 600);
    if (!label || hour === null || minute === null || duration === null) return;

    const color = SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length];
    setNewSubject({ label: '', hour: '', minute: '', duration: '' });
    void (async () => {
      const created = await createSubject({ label, start: { hour, minute }, durationMin: duration, color });
      if (created) {
        setActiveSubjectId(created.id);
        applySubject(created);
      }
    })();
  };

  const handleStartPause = () => {
    if (!activeSubject) return;
    if (isRunning) {
      setIsRunning(false);
      return;
    }
    if (remainingSeconds <= 0) return;

    if (!sessionStart) {
      setSessionStart(new Date());
      setCompletedStageResults([]);
      if (activeSubject.strategy.length > 0) {
        setCurrentStageIndex(0);
        setStageStartRemaining(remainingSeconds);
      } else {
        setCurrentStageIndex(null);
        setStageStartRemaining(null);
      }
    }

    setIsRunning(true);
  };

  const handleStop = () => {
    setIsRunning(false);
  };

  const handleOpenSavePrompt = () => {
    if (!sessionStart || !activeSubject) return;
    setIsRunning(false);
    setShowSavePrompt(true);
  };

  const buildStageResults = (status: 'completed' | 'stopped'): StageResult[] | undefined => {
    if (!activeSubject?.strategy.length) {
      return completedStageResults.length ? completedStageResults : undefined;
    }

    let results = [...completedStageResults];
    if (currentStageIndex !== null && stageStartRemaining !== null) {
      const current = activeSubject.strategy[currentStageIndex];
      if (current) {
        const actualSeconds = Math.max(stageStartRemaining - remainingSeconds, 0);
        results = results.filter(r => r.id !== current.id);
        results.push({
          id: current.id,
          label: current.label,
          plannedMinutes: current.minutes,
          actualSeconds,
          status:
            status === 'completed' && currentStageIndex === activeSubject.strategy.length - 1 ? 'completed' : 'partial',
        });
      }
    }
    return results.length ? results : undefined;
  };

  const handleSaveSession = () => {
    if (!sessionStart || !activeSubject) return;
    const finishedAt = new Date();
    const plannedSeconds = activeSubject.durationMin * 60;
    const spentSeconds = Math.max(plannedSeconds - remainingSeconds, 0);
    const status = remainingSeconds <= 0 ? 'completed' : 'stopped';
    const stageResults = buildStageResults(status);

    addRecord({
      subjectId: activeSubject.id,
      subject: activeSubject.label,
      startedAt: sessionStart.toISOString(),
      finishedAt: finishedAt.toISOString(),
      plannedMinutes: activeSubject.durationMin,
      spentSeconds,
      status,
      stageResults,
      note: reflection.trim() || undefined,
    });

    setShowSavePrompt(false);
    setReflection('');
    setSessionStart(null);
    setIsRunning(false);
    resetStageProgress();
  };

  const handleCancelSave = () => {
    setShowSavePrompt(false);
    setReflection('');
  };

  const handleSignOut = async () => {
    await signOut();
    setShowSavePrompt(false);
    resetStageProgress();
    router.replace('/login');
  };

  const openStrategyModal = (subject: SubjectInfo) => {
    setStrategyModalSubjectId(subject.id);
    setStrategyDraft(subject.strategy.map(b => ({ ...b })));
    setSubjectEdit({
      label: subject.label,
      hour: `${subject.start.hour}`,
      minute: `${subject.start.minute}`,
      duration: `${subject.durationMin}`,
    });
  };

  const closeStrategyModal = () => {
    setStrategyModalSubjectId(null);
    setStrategyDraft([]);
  };

  const totalStrategyMinutes = useMemo(
    () => strategyDraft.reduce((sum, block) => sum + (Number.isFinite(block.minutes) ? block.minutes : 0), 0),
    [strategyDraft],
  );

  const segments = useMemo(() => {
    const total = Math.max(1, strategyModalSubject?.durationMin ?? 1);
    let offset = 0;
    return strategyDraft
      .filter(b => b.minutes > 0)
      .map((block, idx) => {
        const widthPercent = (block.minutes / total) * 100;
        const leftPercent = (offset / total) * 100;
        offset += block.minutes;
        return {
          id: block.id,
          label: block.label,
          widthPercent,
          leftPercent,
          color: STRATEGY_COLORS[idx % STRATEGY_COLORS.length],
        };
      });
  }, [strategyDraft, strategyModalSubject]);

  const liveSegments = useMemo(() => {
    if (!activeSubject?.strategy.length) return [];
    const total = Math.max(1, activeSubject.durationMin);
    let offset = 0;
    return activeSubject.strategy
      .filter(b => b.minutes > 0)
      .map((block, idx) => {
        const widthPercent = (block.minutes / total) * 100;
        const leftPercent = (offset / total) * 100;
        offset += block.minutes;
        return {
          id: block.id,
          label: block.label,
          widthPercent,
          leftPercent,
          color: STRATEGY_COLORS[idx % STRATEGY_COLORS.length],
        };
      });
  }, [activeSubject]);

  const elapsedRatio = useMemo(() => {
    if (!activeSubject) return 0;
    const total = activeSubject.durationMin * 60;
    return total > 0 ? Math.min(1, Math.max(0, (total - remainingSeconds) / total)) : 0;
  }, [activeSubject, remainingSeconds]);

  const handleAddStrategyBlock = () => {
    const next: StrategyBlock = { id: makeId(), label: '', minutes: 5 };
    setStrategyDraft(prev => [...prev, next]);
  };

  const handleRemoveStrategyBlock = (blockId: string) => {
    setStrategyDraft(prev => prev.filter(b => b.id !== blockId));
  };

  const handleSaveStrategy = () => {
    if (!strategyModalSubject) return;
    const nextLabel = subjectEdit.label.trim();
    const nextHour = clampInt(subjectEdit.hour, 0, 23);
    const nextMinute = clampInt(subjectEdit.minute, 0, 59);
    const nextDuration = clampInt(subjectEdit.duration, 1, 600);
    if (!nextLabel || nextHour === null || nextMinute === null || nextDuration === null) return;

    const cleaned = strategyDraft
      .map(b => ({ ...b, label: b.label.trim(), minutes: Number.isFinite(b.minutes) ? b.minutes : 0 }))
      .filter(b => b.label && b.minutes > 0);

    const updatedSubject: SubjectInfo = {
      ...strategyModalSubject,
      label: nextLabel,
      start: { hour: nextHour, minute: nextMinute },
      durationMin: nextDuration,
      strategy: cleaned.map((b, idx) => ({ ...b, id: b.id || `${strategyModalSubject.id}-${idx}` })),
    };

    void updateSubject(updatedSubject);
    void setStrategy(
      strategyModalSubject.id,
      cleaned.map(b => ({ label: b.label, minutes: b.minutes })),
    );
    setIsRunning(false);
    resetStageProgress();
    applySubject(updatedSubject);
    closeStrategyModal();
  };

  const handleCompleteStage = () => {
    if (!activeSubject?.strategy.length) return;
    if (currentStageIndex === null || stageStartRemaining === null) return;
    const current = activeSubject.strategy[currentStageIndex];
    if (!current) return;

    const actualSeconds = Math.max(stageStartRemaining - remainingSeconds, 0);
    setCompletedStageResults(prev => [
      ...prev.filter(r => r.id !== current.id),
      { id: current.id, label: current.label, plannedMinutes: current.minutes, actualSeconds, status: 'completed' },
    ]);

    const nextIndex = currentStageIndex + 1;
    if (nextIndex >= activeSubject.strategy.length) {
      setCurrentStageIndex(null);
      setStageStartRemaining(null);
      return;
    }

    setCurrentStageIndex(nextIndex);
    setStageStartRemaining(remainingSeconds);
  };

  const statusText = remainingSeconds > 0 ? formatRemaining(remainingSeconds) : '시험 종료';
  const activeStartText = activeSubject ? `${formatHHMM(buildStartDate(activeSubject.start))} 시작` : '-';

  return (
    <>
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>{TITLE}</Text>
            <Pressable onPress={handleSignOut} hitSlop={10}>
              <Text style={styles.logoutText}>로그아웃</Text>
            </Pressable>
          </View>

          <View style={styles.clockCard}>
            <ClockFace date={simulatedTime} accent={activeSubject?.color} />
            <Text style={styles.timerText}>{statusText}</Text>
            <Text style={styles.metaText}>
              {activeSubject ? `${activeSubject.label} · ${activeStartText} · ${activeSubject.durationMin}분` : ''}
            </Text>

            {activeSubject?.strategy.length ? (
              <View style={styles.stageSection}>
                {currentStageIndex !== null && activeSubject.strategy[currentStageIndex] ? (
                  <View style={styles.stageRow}>
                    <View style={styles.stageInfo}>
                      <Text style={styles.stageTitle}>현재 단계</Text>
                      <Text style={styles.stageText}>
                        {activeSubject.strategy[currentStageIndex].label} ({activeSubject.strategy[currentStageIndex].minutes}분 계획)
                      </Text>
                    </View>
                    <Pressable
                      style={[styles.stageButton, (!isRunning || stageStartRemaining === null) && styles.buttonDisabled]}
                      onPress={handleCompleteStage}
                      disabled={!isRunning || stageStartRemaining === null}>
                      <Text style={styles.stageButtonLabel}>단계 완료</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.stageDoneText}>설정된 모든 단계를 완료했습니다.</Text>
                )}
                <View style={styles.timerTimelineBar}>
                  {liveSegments.map(seg => (
                    <View
                      key={seg.id}
                      style={[
                        styles.timerTimelineSegment,
                        { width: `${seg.widthPercent}%`, left: `${seg.leftPercent}%`, backgroundColor: seg.color },
                      ]}
                    />
                  ))}
                  <View style={[styles.timerTimelineProgress, { width: `${elapsedRatio * 100}%` }]} />
                </View>
              </View>
            ) : null}

            <View style={styles.controlsRow}>
              <Pressable
                style={[
                  styles.controlButton,
                  styles.primaryButton,
                  (!activeSubject || remainingSeconds <= 0) && styles.buttonDisabled,
                ]}
                onPress={handleStartPause}
                disabled={!activeSubject || remainingSeconds <= 0}>
                <Text style={styles.primaryButtonLabel}>{isRunning ? '일시정지' : '시작'}</Text>
              </Pressable>
              <Pressable style={[styles.controlButton, styles.ghostButton]} onPress={handleStop}>
                <Text style={styles.ghostButtonLabel}>정지</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.controlButton,
                  styles.ghostButton,
                  (!sessionStart || !activeSubject) && styles.buttonDisabled,
                ]}
                onPress={handleOpenSavePrompt}
                disabled={!sessionStart || !activeSubject}>
                <Text style={styles.ghostButtonLabel}>저장</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>과목 선택</Text>
            {subjectsError ? (
              <Text style={styles.warningText} numberOfLines={3}>
                저장(동기화) 연결에 문제가 있어 로컬로만 표시 중입니다. Supabase 테이블/RLS 설정을 확인하세요. ({subjectsError})
              </Text>
            ) : null}
            <View style={styles.subjectList}>
              {subjects.map(subject => (
                <View key={subject.id} style={styles.subjectRow}>
                  <View style={styles.subjectCardWrap}>
                    <Pressable
                      style={[
                        styles.subjectCard,
                        { borderColor: subject.color },
                        subject.id === activeSubjectId && { backgroundColor: subject.color },
                      ]}
                      onPress={() => handleSelectSubject(subject.id)}>
                      <Text
                        style={[
                          styles.subjectButtonText,
                          subject.id === activeSubjectId && styles.subjectButtonTextActive,
                        ]}>
                        {subject.label}
                      </Text>
                      <Text
                        style={[
                          styles.subjectButtonMeta,
                          subject.id === activeSubjectId && styles.subjectButtonTextActive,
                        ]}>
                        {formatHHMM(buildStartDate(subject.start))} · {subject.durationMin}분
                      </Text>
                      {subject.strategy.length ? (
                        <Text
                          style={[
                            styles.strategyPreviewLine,
                            subject.id === activeSubjectId && styles.subjectButtonTextActive,
                          ]}
                          numberOfLines={2}>
                          {subject.strategy.map(b => `${b.label}(${b.minutes}분)`).join(' · ')}
                        </Text>
                      ) : null}
                    </Pressable>
                    <Pressable style={styles.subjectGearButton} onPress={() => openStrategyModal(subject)} hitSlop={10}>
                      <Text style={[styles.gearText, subject.id === activeSubjectId && styles.subjectButtonTextActive]}>
                        ⚙
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.addSubjectCard}>
              <Text style={styles.addSubjectTitle}>과목 추가</Text>
              <View style={styles.addSubjectRow}>
                <TextInput
                  style={[styles.input, styles.inputWide]}
                  placeholder="과목명 (예: 수학, 영어)"
                  value={newSubject.label}
                  onChangeText={t => setNewSubject(s => ({ ...s, label: t }))}
                />
                <TextInput
                  style={[styles.input, styles.inputSmall]}
                  placeholder="시(0-23)"
                  keyboardType="number-pad"
                  value={newSubject.hour}
                  onChangeText={t => setNewSubject(s => ({ ...s, hour: t }))}
                />
                <TextInput
                  style={[styles.input, styles.inputSmall]}
                  placeholder="분(0-59)"
                  keyboardType="number-pad"
                  value={newSubject.minute}
                  onChangeText={t => setNewSubject(s => ({ ...s, minute: t }))}
                />
              </View>
              <View style={styles.addSubjectRow}>
                <TextInput
                  style={[styles.input, styles.inputWide]}
                  placeholder="수업 시간(분) 예: 50"
                  keyboardType="number-pad"
                  value={newSubject.duration}
                  onChangeText={t => setNewSubject(s => ({ ...s, duration: t }))}
                />
                <Pressable style={[styles.controlButton, styles.primaryButton]} onPress={handleAddSubject}>
                  <Text style={styles.primaryButtonLabel}>추가</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>

      <Modal transparent visible={showSavePrompt} animationType="fade" onRequestClose={handleCancelSave}>
        <Pressable style={styles.modalBackdrop} onPress={handleCancelSave}>
          <Pressable style={styles.modalCard} onPress={e => e.stopPropagation()}>
            <Text style={styles.modalTitle}>기록 저장</Text>
            <Text style={styles.modalSubtitle}>이번 시험에 대한 회고를 남겨보세요.</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="회고를 입력하세요 (선택)"
              multiline
              value={reflection}
              onChangeText={setReflection}
            />
            <View style={styles.modalActions}>
              <Pressable style={styles.modalButtonGhost} onPress={handleCancelSave}>
                <Text style={styles.modalButtonGhostLabel}>취소</Text>
              </Pressable>
              <Pressable style={styles.modalButtonPrimary} onPress={handleSaveSession}>
                <Text style={styles.modalButtonPrimaryLabel}>저장</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal transparent visible={!!strategyModalSubject} animationType="fade" onRequestClose={closeStrategyModal}>
        <Pressable style={styles.modalBackdrop} onPress={closeStrategyModal}>
          <Pressable style={styles.modalCard} onPress={e => e.stopPropagation()}>
            <Text style={styles.modalTitle}>{strategyModalSubject ? `${strategyModalSubject.label} 설정` : '과목 설정'}</Text>

            <View style={styles.strategyMetaRow}>
              <TextInput
                style={[styles.input, styles.inputWide]}
                placeholder="과목명 (예: 수학, 영어)"
                value={subjectEdit.label}
                onChangeText={t => setSubjectEdit(prev => ({ ...prev, label: t }))}
              />
            </View>
            <View style={styles.strategyMetaRow}>
              <TextInput
                style={[styles.input, styles.inputTiny]}
                placeholder="시(0-23)"
                keyboardType="number-pad"
                value={subjectEdit.hour}
                onChangeText={t => setSubjectEdit(prev => ({ ...prev, hour: t }))}
              />
              <TextInput
                style={[styles.input, styles.inputTiny]}
                placeholder="분(0-59)"
                keyboardType="number-pad"
                value={subjectEdit.minute}
                onChangeText={t => setSubjectEdit(prev => ({ ...prev, minute: t }))}
              />
              <TextInput
                style={[styles.input, styles.inputTiny]}
                placeholder="수업 시간(분) 예: 50"
                keyboardType="number-pad"
                value={subjectEdit.duration}
                onChangeText={t => setSubjectEdit(prev => ({ ...prev, duration: t }))}
              />
            </View>

            <Text style={styles.modalSubtitle}>
              전체 {subjectEdit.duration || strategyModalSubject?.durationMin || 0}분 중 {totalStrategyMinutes}분 설정됨
            </Text>
            <View style={styles.timelineBar}>
              {segments.map(seg => (
                <View
                  key={seg.id}
                  style={[
                    styles.timelineSegment,
                    { width: `${seg.widthPercent}%`, left: `${seg.leftPercent}%`, backgroundColor: seg.color },
                  ]}>
                  {seg.widthPercent > 9 ? <Text style={styles.timelineSegmentLabel}>{seg.label}</Text> : null}
                </View>
              ))}
            </View>

            <View style={styles.strategyList}>
              {strategyDraft.map((block, idx) => (
                <View key={block.id} style={styles.strategyRow}>
                  <TextInput
                    style={[styles.input, styles.strategyLabelInput]}
                    placeholder={`단계 ${idx + 1} (예: A파트)`}
                    value={block.label}
                    onChangeText={t => setStrategyDraft(prev => prev.map(b => (b.id === block.id ? { ...b, label: t } : b)))}
                  />
                  <TextInput
                    style={[styles.input, styles.strategyMinuteInput]}
                    placeholder="분"
                    keyboardType="number-pad"
                    value={block.minutes ? `${block.minutes}` : ''}
                    onChangeText={t => {
                      const next = Number.parseInt(t, 10);
                      setStrategyDraft(prev =>
                        prev.map(b => (b.id === block.id ? { ...b, minutes: Number.isNaN(next) ? 0 : next } : b)),
                      );
                    }}
                  />
                  <Pressable style={styles.removeStrategyButton} onPress={() => handleRemoveStrategyBlock(block.id)}>
                    <Text style={styles.removeStrategyLabel}>×</Text>
                  </Pressable>
                </View>
              ))}
            </View>

            <Pressable style={styles.addStrategyButton} onPress={handleAddStrategyBlock} hitSlop={10}>
              <Text style={styles.addStrategyLabel}>+</Text>
            </Pressable>

            <View style={styles.modalActions}>
              <Pressable style={styles.modalButtonGhost} onPress={closeStrategyModal}>
                <Text style={styles.modalButtonGhostLabel}>닫기</Text>
              </Pressable>
              <Pressable style={styles.modalButtonPrimary} onPress={handleSaveStrategy}>
                <Text style={styles.modalButtonPrimaryLabel}>저장</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#eef1f7',
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 32,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
  },
  logoutText: {
    color: '#0f62fe',
    fontWeight: '700',
  },
  clockCard: {
    borderRadius: 20,
    backgroundColor: '#fff',
    padding: 18,
    shadowColor: '#0f172a',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 24,
    elevation: 4,
    gap: 10,
    alignItems: 'center',
  },
  clockWrap: {
    borderRadius: 999,
    backgroundColor: '#fff',
    padding: 4,
  },
  timerText: {
    fontSize: 34,
    fontWeight: '800',
    color: '#111d4a',
  },
  metaText: {
    color: '#5f6679',
    marginTop: -4,
  },
  controlsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  controlButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    minWidth: 92,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButton: {
    backgroundColor: '#111d4a',
  },
  primaryButtonLabel: {
    color: '#fff',
    fontWeight: '800',
  },
  ghostButton: {
    backgroundColor: '#f2f4fa',
  },
  ghostButtonLabel: {
    color: '#111d4a',
    fontWeight: '800',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  warningText: {
    color: '#b45309',
    fontSize: 12,
    lineHeight: 16,
    backgroundColor: '#fffbeb',
    borderColor: '#f59e0b',
    borderWidth: 1,
    padding: 10,
    borderRadius: 12,
  },
  subjectList: {
    gap: 12,
  },
  subjectRow: {
    gap: 6,
  },
  subjectCardWrap: {
    position: 'relative',
  },
  subjectCard: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 2,
    backgroundColor: '#fff',
    gap: 2,
  },
  subjectButtonText: {
    fontWeight: '900',
    color: '#0f172a',
    fontSize: 15,
  },
  subjectButtonMeta: {
    color: '#5f6679',
    fontWeight: '700',
    fontSize: 12,
  },
  subjectButtonTextActive: {
    color: '#fff',
  },
  subjectGearButton: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 999,
    backgroundColor: 'rgba(242,244,250,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearText: {
    fontSize: 16,
  },
  strategyPreviewLine: {
    color: '#4c5366',
    fontSize: 12,
    lineHeight: 16,
  },
  addSubjectCard: {
    marginTop: 8,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#fff',
    gap: 10,
  },
  addSubjectTitle: {
    fontWeight: '800',
    color: '#0f172a',
  },
  addSubjectRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  input: {
    borderWidth: 1,
    borderColor: '#ced4e0',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#fff',
  },
  inputWide: {
    flex: 1,
  },
  inputSmall: {
    width: 68,
    textAlign: 'center',
  },
  stageSection: {
    width: '100%',
    gap: 8,
    marginTop: 6,
  },
  stageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  stageInfo: {
    flex: 1,
    gap: 2,
  },
  stageTitle: {
    fontSize: 12,
    color: '#5f6679',
    fontWeight: '800',
  },
  stageText: {
    fontWeight: '800',
    color: '#0f172a',
  },
  stageButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#111d4a',
  },
  stageButtonLabel: {
    color: '#fff',
    fontWeight: '800',
  },
  stageDoneText: {
    color: '#5f6679',
    fontWeight: '700',
  },
  timerTimelineBar: {
    width: '100%',
    height: 12,
    borderRadius: 999,
    backgroundColor: '#e2e6f1',
    overflow: 'hidden',
    position: 'relative',
  },
  timerTimelineSegment: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  timerTimelineProgress: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(17,29,74,0.25)',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,10,25,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '90%',
    maxWidth: 480,
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  modalSubtitle: {
    color: '#5f6679',
  },
  modalInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: '#d6dbe6',
    borderRadius: 12,
    padding: 12,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 4,
  },
  modalButtonGhost: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  modalButtonGhostLabel: {
    color: '#5f6679',
    fontWeight: '700',
  },
  modalButtonPrimary: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: '#111d4a',
  },
  modalButtonPrimaryLabel: {
    color: '#fff',
    fontWeight: '800',
  },
  timelineBar: {
    width: TIMELINE_WIDTH,
    height: 30,
    borderRadius: 999,
    backgroundColor: '#e2e6f1',
    overflow: 'hidden',
    position: 'relative',
    alignSelf: 'flex-start',
  },
  timelineSegment: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  timelineSegmentLabel: {
    fontSize: 10,
    color: '#fff',
    fontWeight: '800',
  },
  strategyList: {
    gap: 8,
  },
  strategyRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  strategyLabelInput: {
    flex: 1,
  },
  strategyMinuteInput: {
    width: 80,
    textAlign: 'center',
  },
  removeStrategyButton: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: '#f2f4fa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeStrategyLabel: {
    fontSize: 18,
    color: '#c44536',
    fontWeight: '900',
  },
  addStrategyButton: {
    borderRadius: 12,
    paddingVertical: 8,
    width: 44,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111d4a',
  },
  addStrategyLabel: {
    color: '#fff',
    fontWeight: '900',
    fontSize: 18,
  },
  strategyMetaRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap',
    width: '100%',
  },
  inputTiny: {
    flex: 1,
    minWidth: 60,
    maxWidth: 80,
    textAlign: 'center',
  },
});
