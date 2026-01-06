import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

export type StageResult = {
  id: string;
  label: string;
  plannedMinutes: number;
  actualSeconds: number;
  status: 'completed' | 'partial';
};

export type ExamRecord = {
  id: string;
  subjectId?: string | null;
  subject: string;
  startedAt: string;
  finishedAt: string;
  plannedMinutes: number;
  spentSeconds: number;
  status: 'completed' | 'stopped';
  stageResults?: StageResult[];
  note?: string;
};

type RecordsContextValue = {
  records: ExamRecord[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  addRecord: (entry: Omit<ExamRecord, 'id'>) => Promise<void>;
};

const RecordsContext = createContext<RecordsContextValue | undefined>(undefined);

type DbRecord = {
  id: string;
  user_id: string;
  subject_id: string | null;
  subject_label: string;
  started_at: string;
  finished_at: string;
  planned_minutes: number;
  spent_seconds: number;
  status: 'completed' | 'stopped';
  note: string | null;
  created_at: string;
};

type DbRecordStage = {
  id: string;
  record_id: string;
  sort_order: number;
  label: string;
  planned_minutes: number;
  actual_seconds: number;
  status: 'completed' | 'partial';
};

function mapRecord(record: DbRecord, stages: DbRecordStage[]): ExamRecord {
  const stageResults = stages
    .filter(s => s.record_id === record.id)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(s => ({
      id: s.id,
      label: s.label,
      plannedMinutes: s.planned_minutes,
      actualSeconds: s.actual_seconds,
      status: s.status,
    }));

  return {
    id: record.id,
    subjectId: record.subject_id,
    subject: record.subject_label,
    startedAt: record.started_at,
    finishedAt: record.finished_at,
    plannedMinutes: record.planned_minutes,
    spentSeconds: record.spent_seconds,
    status: record.status,
    stageResults: stageResults.length ? stageResults : undefined,
    note: record.note ?? undefined,
  };
}

const makeLocalId = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function RecordsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [records, setRecords] = useState<ExamRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);

    const { data: recordRows, error: recordError } = await supabase
      .from('exam_records')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (recordError) {
      setError(recordError.message);
      setLoading(false);
      return;
    }

    const recordIds = (recordRows as DbRecord[]).map(r => r.id);
    let stages: DbRecordStage[] = [];
    if (recordIds.length) {
      const { data: stageRows, error: stageError } = await supabase
        .from('exam_record_stages')
        .select('*')
        .in('record_id', recordIds)
        .order('sort_order', { ascending: true });

      if (stageError) {
        setError(stageError.message);
      } else {
        stages = (stageRows as DbRecordStage[]) ?? [];
      }
    }

    setRecords((recordRows as DbRecord[]).map(r => mapRecord(r, stages)));
    setLoading(false);
  };

  useEffect(() => {
    if (!user) {
      setRecords([]);
      setLoading(false);
      setError(null);
      return;
    }
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const value = useMemo<RecordsContextValue>(
    () => ({
      records,
      loading,
      error,
      refresh,
      async addRecord(entry) {
        if (!user) return;

        const localId = makeLocalId();
        const optimistic: ExamRecord = { ...entry, id: localId };
        setRecords(prev => [optimistic, ...prev]);

        const { data: created, error } = await supabase
          .from('exam_records')
          .insert({
            user_id: user.id,
            subject_id: entry.subjectId ?? null,
            subject_label: entry.subject,
            started_at: entry.startedAt,
            finished_at: entry.finishedAt,
            planned_minutes: entry.plannedMinutes,
            spent_seconds: entry.spentSeconds,
            status: entry.status,
            note: entry.note ?? null,
          })
          .select('*')
          .single();

        if (error || !created) {
          setError(error?.message ?? '기록 저장에 실패했습니다.');
          return;
        }

        const stages = entry.stageResults ?? [];
        if (stages.length) {
          const payload = stages.map((s, idx) => ({
            record_id: (created as DbRecord).id,
            sort_order: idx,
            label: s.label,
            planned_minutes: s.plannedMinutes,
            actual_seconds: s.actualSeconds,
            status: s.status,
          }));
          const { error: stageError } = await supabase.from('exam_record_stages').insert(payload);
          if (stageError) {
            setError(stageError.message);
          }
        }

        const mapped = mapRecord(
          created as DbRecord,
          (entry.stageResults ?? []).map((s, idx) => ({
            id: `${localId}-stage-${idx}`,
            record_id: (created as DbRecord).id,
            sort_order: idx,
            label: s.label,
            planned_minutes: s.plannedMinutes,
            actual_seconds: s.actualSeconds,
            status: s.status,
          })),
        );
        setRecords(prev => [mapped, ...prev.filter(r => r.id !== localId)]);

        // 최신 상태 동기화를 위해 백그라운드 새로고침
        void refresh();
      },
    }),
    [records, loading, user],
  );

  return <RecordsContext.Provider value={value}>{children}</RecordsContext.Provider>;
}

export function useRecords() {
  const value = useContext(RecordsContext);
  if (!value) {
    throw new Error('useRecords는 RecordsProvider 내부에서만 사용할 수 있습니다.');
  }
  return value;
}

