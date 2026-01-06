import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://dhjevcvgparfqbxjiroh.supabase.co';
// 공개키(Publishable key)를 환경변수 우선, 없으면 하드코드된 값으로 사용
const supabaseAnonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.EXPO_PUBLIC_SUPABASE_KEY ??
  process.env.SUPABASE_KEY ??
  'sb_publishable_q13rFicZ_Px3hHTsTaFeyA_fWXKf4Ob';

if (!supabaseAnonKey) {
  throw new Error(
    'Supabase 키가 설정되지 않았습니다. EXPO_PUBLIC_SUPABASE_ANON_KEY 값을 확인하세요.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
