import { AuthScreen } from '@/components/auth/AuthScreen';

export const metadata = { title: 'New password · GradeFlow AI' };

export default function ResetPasswordPage() {
  return <AuthScreen mode="reset" />;
}
