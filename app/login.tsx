import { useEffect, useState } from 'react';
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';

import { useAuth } from '@/context/AuthContext';

function formatAuthError(message?: string, status?: number) {
  if (status === 429) return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
  if (status === 400) {
    return '이메일/비밀번호가 올바른지 확인하거나, 회원가입 후 이메일 인증이 필요할 수 있어요.';
  }
  if (message?.toLowerCase().includes('email')) {
    return '이메일을 확인해 주세요.';
  }
  if (message?.toLowerCase().includes('password')) {
    return '비밀번호를 확인해 주세요.';
  }
  return message ?? '알 수 없는 오류가 발생했습니다.';
}

export default function LoginScreen() {
  const { signIn, signUp, user } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) {
      router.replace('/');
    }
  }, [user, router]);

  const handleSubmit = async () => {
    if (loading) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      Alert.alert('확인', '이메일과 비밀번호를 입력해 주세요.');
      return;
    }
    setLoading(true);
    const action = isSignUp ? signUp : signIn;
    const result = await action(trimmedEmail, password);
    setLoading(false);

    if (result.error) {
      Alert.alert('오류', formatAuthError(result.error, result.status));
      return;
    }
    if (isSignUp) {
      Alert.alert('확인', '회원가입이 완료되었습니다. 이메일 인증이 필요할 수 있어요.');
    }
    router.replace('/');
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>{isSignUp ? '회원가입' : '로그인'}</Text>

        <TextInput
          style={styles.input}
          placeholder="이메일"
          keyboardType="email-address"
          autoCapitalize="none"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={styles.input}
          placeholder="비밀번호"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />

        <Pressable style={[styles.button, loading && styles.buttonDisabled]} onPress={handleSubmit} disabled={loading}>
          <Text style={styles.buttonLabel}>
            {loading ? '처리 중...' : isSignUp ? '회원가입' : '로그인'}
          </Text>
        </Pressable>

        <Pressable onPress={() => setIsSignUp(prev => !prev)} disabled={loading}>
          <Text style={styles.switchText}>
            {isSignUp ? '이미 계정이 있나요? 로그인' : '처음이신가요? 회원가입'}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#eef1f7',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    padding: 24,
    borderRadius: 20,
    backgroundColor: '#fff',
    shadowColor: '#0f172a',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 30,
    elevation: 4,
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 12,
    textAlign: 'center',
    color: '#0f172a',
  },
  input: {
    borderWidth: 1,
    borderColor: '#ced4e0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  button: {
    marginTop: 4,
    borderRadius: 12,
    backgroundColor: '#111d4a',
    paddingVertical: 14,
  },
  buttonLabel: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '800',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  switchText: {
    textAlign: 'center',
    color: '#0f62fe',
    marginTop: 8,
    fontWeight: '700',
  },
});

