import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, KeyRound, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo.jsx';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

const schema = z.object({
  email: z.string().email('Email không hợp lệ'),
  method: z.enum(['otp', 'link']),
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
const METHODS = [
  { value: 'otp', icon: KeyRound, title: 'Mã xác nhận 6 số', hint: 'Đọc mã trong email rồi nhập ở đây. Hợp khi mở email trên máy khác.' },
  { value: 'link', icon: Link2, title: 'Đường link', hint: 'Bấm link trong email để tới thẳng trang đặt mật khẩu mới.' },
];

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(null); // { email, method }

  return (
    <AuthScreen>
      <Seo title="Quên mật khẩu — LearningJS" />
      <div className="mb-8">
        <Logo size={18} onDark />
      </div>
      <div className="bg-bg-1 rounded-2xl border border-white/10 shadow-2xl p-6 sm:p-8">
        {!sent && <EmailStep onSent={setSent} />}
        {sent?.method === 'otp' && <CodeStep email={sent.email} onBack={() => setSent(null)} />}
        {sent?.method === 'link' && <LinkStep email={sent.email} onBack={() => setSent(null)} />}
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
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema), defaultValues: { method: 'otp' },
  });

  const onSubmit = async (data) => {
    try {
      await api.post('/api/auth/forgot-password', data);
      onSent(data);
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa gửi được email. Thử lại sau giây lát.'));
    }
  };

  return (
    <>
      <h1 className="display text-[28px] mb-1.5">Quên mật khẩu?</h1>
      <p className="text-ink-3 text-[14px] leading-relaxed mb-6">
        Nhập email tài khoản và chọn cách xác nhận. Cả hai cách đều gửi tới hộp thư của bạn.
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
        <fieldset>
          <legend className="font-mono text-[13px] font-medium text-ink-2 mb-1.5">Cách xác nhận</legend>
          <div className="flex flex-col gap-2">
            {METHODS.map(({ value, icon: Icon, title, hint }) => (
              <label key={value} className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border border-edge p-3 transition-colors hover:bg-bg-2',
                'has-[:checked]:border-accent has-[:checked]:bg-accent/5',
                'has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-accent/15',
              )}>
                <input type="radio" value={value} {...register('method')} className="mt-1 h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium text-ink">{title}</span>
                  <span className="block text-[13px] leading-snug text-ink-3">{hint}</span>
                </span>
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" size="lg" disabled={isSubmitting} className="justify-center shadow">
          {isSubmitting ? 'Đang gửi…' : 'Gửi email →'}
        </Button>
      </form>
    </>
  );
}

/** "Gửi lại" có đếm ngược + quay về chọn email / cách khác — dùng chung cho bước mã và bước link. */
function ResendRow({ email, method, onBack, onResent }) {
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const resend = async () => {
    setBusy(true);
    try {
      await api.post('/api/auth/forgot-password', { email, method });
      setWait(RESEND_SECONDS);
      onResent?.();
      toast.success(method === 'link' ? 'Đã yêu cầu link mới. Link cũ không còn dùng được.' : 'Đã yêu cầu mã mới. Mã cũ không còn dùng được.');
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa gửi lại được email. Thử lại sau giây lát.'));
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px]">
      <button type="button" onClick={resend} disabled={busy || wait > 0}
        className="min-h-6 text-accent underline underline-offset-2 disabled:text-ink-3 disabled:no-underline">
        {wait > 0 ? `Gửi lại sau ${wait} giây` : 'Gửi lại email'}
      </button>
      <button type="button" onClick={onBack} className="min-h-6 text-ink-3 hover:text-ink">Đổi email hoặc cách khác</button>
    </div>
  );
}

function LinkStep({ email, onBack }) {
  return (
    <>
      <h1 className="display text-[28px] mb-1.5">Kiểm tra hộp thư</h1>
      <p className="text-ink-2 text-[14px] leading-relaxed">
        Nếu <span className="text-ink font-semibold [overflow-wrap:anywhere]">{email}</span> có tài khoản, đường link đặt
        mật khẩu mới sẽ tới hộp thư trong ít phút và có hiệu lực 60 phút. Không thấy thì xem thư mục Spam.
      </p>
      <ResendRow email={email} method="link" onBack={onBack} />
    </>
  );
}

function CodeStep({ email, onBack }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
      <ResendRow email={email} method="otp" onBack={onBack} onResent={() => { setCode(''); setError(''); }} />
    </>
  );
}
