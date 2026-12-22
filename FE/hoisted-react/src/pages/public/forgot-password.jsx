import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo.jsx';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';

const schema = z.object({
  email: z.string().email('Email không hợp lệ'),
});

/* Dark auth backdrop shared with login/register's brand panel */
export function AuthScreen({ children }) {
  return (
    <div className="min-h-dvh flex items-center justify-center p-6 relative overflow-hidden bg-navy">
      <div
        className="absolute inset-0 pointer-events-none"
        aria-hidden="true"
        style={{
          backgroundImage:
            'linear-gradient(rgb(255 255 255 / 0.05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.05) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
          maskImage: 'linear-gradient(to bottom, transparent, black 15%, black 80%, transparent)',
        }}
      />
      <div className="relative w-full max-w-[440px]">{children}</div>
    </div>
  );
}

const RESEND_SECONDS = 60; // khớp BE services/password-otp.js

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState('');

  return (
    <AuthScreen>
      <Seo title="Quên mật khẩu — LearningJS" />
      <div className="mb-8">
        <Logo size={18} onDark />
      </div>
      <div className="bg-bg-1 rounded-2xl border border-white/10 shadow-2xl p-6 sm:p-8">
        {sentTo
          ? <CodeStep email={sentTo} onChangeEmail={() => setSentTo('')} />
          : <EmailStep onSent={setSentTo} />}
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 mt-6 text-[13px] text-ink-3 hover:text-ink font-mono transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Quay lại đăng nhập
        </Link>
      </div>
    </AuthScreen>
  );
}

function EmailStep({ onSent }) {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });

  const onSubmit = async ({ email }) => {
    try {
      await api.post('/api/auth/forgot-password', { email });
      onSent(email);
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa gửi được mã xác nhận. Thử lại sau giây lát.'));
    }
  };

  return (
    <>
      <h1 className="display text-[28px] mb-1.5">Quên mật khẩu?</h1>
      <p className="text-ink-3 text-[14px] leading-relaxed mb-6">
        Nhập email tài khoản, chúng tôi sẽ gửi mã xác nhận 6 số tới hộp thư của bạn.
      </p>
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        <div>
          <label htmlFor="fp-email" className="font-mono text-[13px] font-medium text-ink-2 mb-1.5 block">Email</label>
          <input
            id="fp-email"
            {...register('email')}
            type="email"
            className="input h-[44px] text-sm w-full rounded-xl"
            placeholder="ban@vidu.com"
            autoComplete="email"
            autoFocus
          />
          {errors.email && <p className="mt-1.5 text-xs text-danger font-mono" role="alert">{errors.email.message}</p>}
        </div>
        <Button type="submit" size="lg" disabled={isSubmitting} className="justify-center shadow">
          {isSubmitting ? 'Đang gửi…' : 'Gửi mã xác nhận →'}
        </Button>
      </form>
    </>
  );
}

function CodeStep({ email, onChangeEmail }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const verify = async (e) => {
    e.preventDefault();
    if (code.length !== 6) { setError('Nhập đủ 6 chữ số trong email'); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/api/auth/verify-reset-otp', { email, code });
      navigate('/reset-password', { replace: true, state: { resetToken: data.token } });
    } catch (err) {
      setError(apiMessage(err, 'Chưa kiểm tra được mã. Thử lại sau giây lát.'));
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    try {
      await api.post('/api/auth/forgot-password', { email });
      setCode(''); setError(''); setWait(RESEND_SECONDS);
      toast.success('Đã yêu cầu mã mới. Mã cũ không còn dùng được.');
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa gửi lại được mã. Thử lại sau giây lát.'));
    } finally { setBusy(false); }
  };

  return (
    <>
      <h1 className="display text-[28px] mb-1.5">Nhập mã xác nhận</h1>
      <p className="text-ink-2 text-[14px] leading-relaxed mb-6">
        Nếu <span className="text-ink font-semibold [overflow-wrap:anywhere]">{email}</span> có tài khoản, mã 6 số sẽ tới
        hộp thư trong ít phút và có hiệu lực 10 phút. Không thấy thì xem thư mục Spam.
      </p>
      <form onSubmit={verify} className="flex flex-col gap-4">
        <div>
          <label htmlFor="fp-code" className="font-mono text-[13px] font-medium text-ink-2 mb-1.5 block">Mã xác nhận</label>
          <input
            id="fp-code"
            value={code}
            onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
            inputMode="numeric"
            autoComplete="one-time-code"
            className="input h-[56px] w-full rounded-xl text-center font-mono text-[24px] tracking-[0.4em]"
            placeholder="000000"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'fp-code-error' : undefined}
            autoFocus
          />
          {error && <p id="fp-code-error" className="mt-1.5 text-xs text-danger font-mono" role="alert">{error}</p>}
        </div>
        <Button type="submit" size="lg" disabled={busy} className="justify-center shadow">Xác nhận →</Button>
      </form>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px]">
        <button type="button" onClick={resend} disabled={busy || wait > 0}
          className="min-h-6 text-accent underline underline-offset-2 disabled:text-ink-3 disabled:no-underline">
          {wait > 0 ? `Gửi lại mã sau ${wait} giây` : 'Gửi lại mã'}
        </button>
        <button type="button" onClick={onChangeEmail} className="min-h-6 text-ink-3 hover:text-ink">Đổi email</button>
      </div>
    </>
  );
}
