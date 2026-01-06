import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

export type StrategyBlock = {
  id: string;
  label: string;
  minutes: number;
};

export type SubjectInfo = {
  id: string;
  label: string;
  start: { hour: number; minute: number };
  durationMin: number;
  color: string;
  strategy: StrategyBlock[];
};

type SubjectsContextValue = {
  subjects: SubjectInfo[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  createSubject: (input: Omit<SubjectInfo, 'id' | 'strategy'>) => Promise<SubjectInfo | null>;
  updateSubject: (subject: SubjectInfo) => Promise<void>;
  deleteSubject: (subjectId: string) => Promise<void>;
  setStrategy: (subjectId: string, blocks: Omit<StrategyBlock, 'id'>[]) => Promise<void>;
};

const SubjectsContext = createContext<SubjectsContextValue | undefined>(undefined);

type DbSubject = {
  id: string;
  user_id: string;
  label: string;
  start_hour: number;
  start_minute: number;
  duration_min: number;
  color: string;
};

type DbStrategy = {
  id: string;
  user_id: string;
  subject_id: string;
  sort_order: number;
  label: string;
  minutes: number;
};

const DEFAULT_SUBJECTS: Omit<SubjectInfo, 'id'>[] = [
  { label: '국어', start: { hour: 8, minute: 40 }, durationMin: 80, color: '#ef4444', strategy: [] },
  { label: '수학', start: { hour: 10, minute: 30 }, durationMin: 100, color: '#3b82f6', strategy: [] },
  { label: '영어', start: { hour: 13, minute: 10 }, durationMin: 70, color: '#10b981', strategy: [] },
  { label: '탐구', start: { hour: 14, minute: 50 }, durationMin: 60, color: '#8b5cf6', strategy: [] },
];

const makeLocalId = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function buildLocalDefaults(): SubjectInfo[] {
  return DEFAULT_SUBJECTS.map(subject => ({ ...subject, id: makeLocalId() }));
}

function mapSubject(subject: DbSubject, strategies: DbStrategy[]) {
  const blocks = strategies
    .filter(s => s.subject_id === subject.id)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(s => ({ id: s.id, label: s.label, minutes: s.minutes }));
  return {
    id: subject.id,
    label: subject.label,
    start: { hour: subject.start_hour, minute: subject.start_minute },
    durationMin: subject.duration_min,
    color: subject.color,
    strategy: blocks,
  } satisfies SubjectInfo;
}

export function SubjectsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [subjects, setSubjects] = useState<SubjectInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    const { data: subjectRows, error: subjectError } = await supabase
      .from('subjects')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true });

    if (subjectError) {
      setError(subjectError.message);
      if (subjects.length === 0) {
        setSubjects(buildLocalDefaults());
      }
      setLoading(false);
      return;
    }

    const { data: strategyRows, error: strategyError } = await supabase
      .from('subject_strategies')
      .select('*')
      .eq('user_id', user.id)
      .order('sort_order', { ascending: true });

    if (strategyError) {
      setError(strategyError.message);
      if (subjects.length === 0) {
        setSubjects(buildLocalDefaults());
      }
      setLoading(false);
      return;
    }

    const mapped = (subjectRows as DbSubject[]).map(s => mapSubject(s, strategyRows as DbStrategy[]));
    setSubjects(mapped);
    setLoading(false);
  };

  const ensureSeed = async () => {
    if (!user) return;
    setError(null);
    const { count, error } = await supabase
      .from('subjects')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id);
    if (error) {
      setError(error.message);
      if (subjects.length === 0) {
        setSubjects(buildLocalDefaults());
      }
      return;
    }
    if ((count ?? 0) > 0) return;

    const payload = DEFAULT_SUBJECTS.map(s => ({
      user_id: user.id,
      label: s.label,
      start_hour: s.start.hour,
      start_minute: s.start.minute,
      duration_min: s.durationMin,
      color: s.color,
    }));
    const { error: insertError } = await supabase.from('subjects').insert(payload);
    if (insertError) {
      setError(insertError.message);
      return;
    }
  };

  useEffect(() => {
    if (!user) {
      setSubjects([]);
      setLoading(false);
      setError(null);
      return;
    }
    (async () => {
      await ensureSeed();
      await refresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const value = useMemo<SubjectsContextValue>(
    () => ({
      subjects,
      loading,
      error,
      refresh,
      async createSubject(input) {
        if (!user) return null;
        const payload = {
          user_id: user.id,
          label: input.label,
          start_hour: input.start.hour,
          start_minute: input.start.minute,
          duration_min: input.durationMin,
          color: input.color,
        };
        const { data, error } = await supabase.from('subjects').insert(payload).select('*').single();
        if (error || !data) {
          setError(error?.message ?? '과목 저장에 실패했습니다.');
          const createdLocal: SubjectInfo = {
            id: makeLocalId(),
            label: input.label,
            start: input.start,
            durationMin: input.durationMin,
            color: input.color,
            strategy: [],
          };
          setSubjects(prev => [...prev, createdLocal]);
          return createdLocal;
        }
        const created = mapSubject(data as DbSubject, []);
        setSubjects(prev => [...prev, created]);
        return created;
      },
      async updateSubject(subject) {
        if (!user) return;
        setSubjects(prev => prev.map(s => (s.id === subject.id ? subject : s)));
        const { error } = await supabase
          .from('subjects')
          .update({
            label: subject.label,
            start_hour: subject.start.hour,
            start_minute: subject.start.minute,
            duration_min: subject.durationMin,
            color: subject.color,
          })
          .eq('id', subject.id)
          .eq('user_id', user.id);
        if (error) setError(error.message);
      },
      async deleteSubject(subjectId) {
        if (!user) return;
        setSubjects(prev => prev.filter(s => s.id !== subjectId));
        const { error } = await supabase.from('subjects').delete().eq('id', subjectId).eq('user_id', user.id);
        if (error) setError(error.message);
      },
      async setStrategy(subjectId, blocks) {
        if (!user) return;
        setSubjects(prev =>
          prev.map(s =>
            s.id === subjectId
              ? {
                  ...s,
                  strategy: blocks.map((b, idx) => ({ id: `${subjectId}-${idx}-${Date.now()}`, ...b })),
                }
              : s,
          ),
        );

        const { error: deleteError } = await supabase
          .from('subject_strategies')
          .delete()
          .eq('subject_id', subjectId)
          .eq('user_id', user.id);
        if (deleteError) {
          setError(deleteError.message);
          return;
        }

        if (blocks.length === 0) return;
        const payload = blocks.map((b, idx) => ({
          user_id: user.id,
          subject_id: subjectId,
          sort_order: idx,
          label: b.label,
          minutes: b.minutes,
        }));
        const { error: insertError } = await supabase.from('subject_strategies').insert(payload);
        if (insertError) {
          setError(insertError.message);
          return;
        }

        await refresh();
      },
    }),
    [subjects, loading, user, error],
  );

  return <SubjectsContext.Provider value={value}>{children}</SubjectsContext.Provider>;
}

export function useSubjects() {
  const ctx = useContext(SubjectsContext);
  if (!ctx) {
    throw new Error('useSubjects는 SubjectsProvider 내부에서만 사용할 수 있습니다.');
  }
  return ctx;
}
