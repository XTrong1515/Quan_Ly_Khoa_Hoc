import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail, ArrowLeft, MailCheck } from 'lucide-react';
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
            'radial-gradient(rgb(255 255 255 / 0.16) 1.2px, transparent 1.5px)',
          backgroundSize: '18px 18px',
          maskImage: 'linear-gradient(to bottom, transparent, black 15%, black 80%, transparent)',
        }}
      />
      <div className="relative w-full max-w-[440px]">{children}</div>
    </div>
  );
}

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    getValues,
  } = useForm({ resolver: zodResolver(schema) });

  const onSubmit = async (data) => {
    try {
      await api.post('/api/auth/forgot-password', { email: data.email });
      setSent(true);
    } catch (err) {
      // Vẫn show sent để không lộ email có tồn tại không
      if (err?.response?.status >= 500) {
        setSent(false);
        toast.error(apiMessage(err, 'Chưa gửi được email đặt lại mật khẩu. Thử lại sau giây lát.'));
      } else {
        setSent(true);
      }
    }
  };

  return (
    <AuthScreen>
      <Seo title="Quên mật khẩu — LearningJS" />

      <div className="mb-8">
        <Logo size={18} onDark />
      </div>

      {!sent ? (
        <div className="bg-bg rounded-lg border-2 border-black p-8 shadow-[8px_8px_0_0_#000]">
          <p className="eyebrow mb-4">
            <span className="text-accent">~/hoisted</span> <span className="text-ink-3">/ quên-mật-khẩu</span>
          </p>
          <div className="w-11 h-11 rounded-sm border-2 border-edge bg-pop shadow-sm grid place-items-center mb-4">
            <Mail className="w-5 h-5 text-navy" aria-hidden="true" />
          </div>
          <h1 className="display text-[24px] mb-1.5">Quên mật khẩu?</h1>
          <p className="text-ink-3 text-[13.5px] leading-relaxed mb-6">
            Nhập email tài khoản — chúng tôi sẽ gửi link đặt lại mật khẩu cho bạn.
          </p>

          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <div>
              <label htmlFor="fp-email" className="font-mono text-[12.5px] font-medium text-ink-2 mb-1.5 block">
                Email
              </label>
              <input
                id="fp-email"
                {...register('email')}
                type="email"
                className="input h-[44px] text-sm w-full rounded-xl"
                placeholder="hoisted@dev.com"
                autoComplete="email"
                autoFocus
              />
              {errors.email && (
                <p className="mt-1.5 text-xs text-danger font-mono" role="alert">{errors.email.message}</p>
              )}
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="justify-center shadow"
            >
              {isSubmitting ? 'Đang gửi…' : 'Gửi link đặt lại →'}
            </Button>
          </form>

          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 mt-6 text-[12.5px] text-ink-3 hover:text-ink font-mono transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Quay lại đăng nhập
          </Link>
        </div>
      ) : (
        <div className="bg-bg rounded-lg border-2 border-black p-8 text-center shadow-[8px_8px_0_0_#000]">
          <div className="w-14 h-14 rounded-sm border-2 border-edge bg-success grid place-items-center mx-auto mb-5 shadow-md">
            <MailCheck className="w-6 h-6 text-success-ink" aria-hidden="true" />
          </div>
          <h1 className="display text-[24px] mb-3">Kiểm tra hộp thư</h1>
          <p className="text-ink-2 text-[13.5px] leading-relaxed mb-5">
            Nếu <span className="text-ink font-semibold">{getValues('email')}</span> tồn tại trong hệ thống,
            bạn sẽ nhận được email hướng dẫn trong vài phút. Link trong email có hiệu lực 1 giờ.
          </p>
          <p className="font-mono text-[11.5px] text-ink-3 bg-bg-2 border-2 border-edge rounded-xl px-4 py-2.5 mb-6">
            Không thấy email? Kiểm tra thư mục Spam hoặc gửi lại.
          </p>
          <button
            onClick={() => setSent(false)}
            className="text-[13px] text-accent underline underline-offset-2 font-mono cursor-pointer hover:opacity-80 transition-opacity"
          >
            Gửi lại email
          </button>
          <div className="mt-5">
            <Link
              to="/login"
              className="text-[12.5px] text-ink-3 hover:text-ink font-mono inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Quay lại đăng nhập
            </Link>
          </div>
        </div>
      )}
    </AuthScreen>
  );
}
