import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Check, ShieldCheck, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo.jsx';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { AuthScreen } from './forgot-password.jsx';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

const schema = z
  .object({
    password: z
      .string()
      .min(8, 'Mật khẩu cần ít nhất 8 ký tự')
      .regex(/[A-Z]/, 'Mật khẩu cần ít nhất 1 chữ in hoa (A–Z)')
      .regex(/[0-9]/, 'Mật khẩu cần ít nhất 1 chữ số')
      .regex(/[^A-Za-z0-9]/, 'Mật khẩu cần ít nhất 1 ký tự đặc biệt (vd: ! @ #)'),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, {
    path: ['confirm'],
    message: 'Hai mật khẩu chưa giống nhau',
  });

const REQS = [
  { label: '≥ 8 ký tự',         test: (pw) => pw.length >= 8 },
  { label: '1 chữ in hoa',      test: (pw) => /[A-Z]/.test(pw) },
  { label: '1 số',              test: (pw) => /[0-9]/.test(pw) },
  { label: '1 ký tự đặc biệt', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { state, hash } = useLocation();
  // Hai đường vào: vé một lần từ trang quên mật khẩu (nhập đúng mã), hoặc link trong email (#token=…)
  const linkToken = new URLSearchParams(hash.slice(1)).get('token');
  const token = linkToken ?? state?.resetToken;
  const [showPw, setShowPw] = useState(false);
  const [done, setDone] = useState(false);

  // Chuyển token khỏi thanh địa chỉ: không nằm lại trong lịch sử, không lộ khi chụp / chia sẻ màn hình
  useEffect(() => {
    if (!linkToken) return;
    setDone(false); // mở link mới ngay trong tab vừa đặt lại xong
    navigate('/reset-password', { replace: true, state: { resetToken: linkToken } });
  }, [linkToken, navigate]);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema) });

  const pw = watch('password') || '';

  const onSubmit = async (data) => {
    try {
      await api.post('/api/auth/reset-password', { token, password: data.password });
      setDone(true);
      toast.success('Đã đặt mật khẩu mới');
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa đặt lại được mật khẩu. Thử lại sau giây lát.'));
    }
  };

  if (!token) {
    return (
      <AuthScreen>
        <Seo title="Cần xác nhận email — LearningJS" />
        <div className="mb-8"><Logo size={18} onDark /></div>
        <div className="bg-bg-1 rounded-2xl border border-white/10 shadow-2xl p-8 text-center">
          <AlertTriangle className="w-10 h-10 mx-auto mb-4 text-danger" aria-hidden="true" />
          <h1 className="display text-[28px] mb-2">Cần xác nhận email</h1>
          <p className="text-ink-2 text-[14px] leading-relaxed mb-6">
            Để đặt mật khẩu mới, hãy lấy mã 6 số hoặc đường link gửi về email trước.
          </p>
          <Link to="/forgot-password">
            <Button size="lg" className="w-full justify-center">Tới trang quên mật khẩu →</Button>
          </Link>
        </div>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <Seo title="Đặt lại mật khẩu — LearningJS" />
      <div className="mb-8"><Logo size={18} onDark /></div>

      {done ? (
        <div className="bg-bg-1 rounded-2xl border border-white/10 shadow-2xl p-8 text-center">
          <ShieldCheck className="w-10 h-10 mx-auto mb-4 text-success" aria-hidden="true" />
          <h1 className="display text-[28px] mb-2">Mật khẩu đã được đặt lại</h1>
          <p className="text-ink-3 text-[14px] mb-6">Bạn có thể đăng nhập bằng mật khẩu mới.</p>
          <Button
            size="lg"
            className="w-full justify-center shadow"
            onClick={() => navigate('/login')}
          >
            Đến trang đăng nhập →
          </Button>
        </div>
      ) : (
        <div className="bg-bg-1 rounded-2xl border border-white/10 shadow-2xl p-8">
          <h1 className="display text-[28px] mb-1.5">Đặt lại mật khẩu</h1>
          <p className="text-ink-3 text-[14px] mb-6">Tạo mật khẩu mới cho tài khoản của bạn.</p>

          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            {/* New password */}
            <div>
              <label htmlFor="rp-password" className="font-mono text-[13px] font-medium text-ink-2 mb-1.5 block">
                Mật khẩu mới
              </label>
              <div className="relative">
                <input
                  id="rp-password"
                  {...register('password')}
                  type={showPw ? 'text' : 'password'}
                  className="input h-[44px] text-sm pr-11 font-mono w-full rounded-xl"
                  placeholder="••••••••"
                  autoComplete="new-password"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg grid place-items-center text-ink-3 hover:text-ink hover:bg-bg-2 transition-colors cursor-pointer"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1.5 text-xs text-danger font-mono" role="alert">{errors.password.message}</p>
              )}
              {pw && (
                <div className="flex flex-wrap gap-2.5 mt-2.5">
                  {REQS.map((r) => {
                    const ok = r.test(pw);
                    return (
                      <span key={r.label} className={cn(
                        'flex items-center gap-1.5 font-mono text-[11px]',
                        ok ? 'text-success' : 'text-ink-3',
                      )}>
                        <span className={cn(
                          'w-[13px] h-[13px] rounded-full grid place-items-center',
                          ok ? 'bg-success' : 'border border-edge',
                        )} aria-hidden="true">
                          {ok && <Check className="w-2 h-2 text-navy" strokeWidth={4} />}
                        </span>
                        {r.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Confirm */}
            <div>
              <label htmlFor="rp-confirm" className="font-mono text-[13px] font-medium text-ink-2 mb-1.5 block">
                Xác nhận mật khẩu
              </label>
              <input
                id="rp-confirm"
                {...register('confirm')}
                type="password"
                className="input h-[44px] text-sm font-mono w-full rounded-xl"
                placeholder="••••••••"
                autoComplete="new-password"
              />
              {errors.confirm && (
                <p className="mt-1.5 text-xs text-danger font-mono" role="alert">{errors.confirm.message}</p>
              )}
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="justify-center mt-1 shadow"
            >
              {isSubmitting ? 'Đang lưu mật khẩu…' : 'Đặt mật khẩu mới →'}
            </Button>
          </form>
          <Link to="/forgot-password" className="mt-6 inline-block text-[13px] text-ink-3 hover:text-ink transition-colors">
            Đã hết hạn? Yêu cầu mã hoặc link mới
          </Link>
        </div>
      )}
    </AuthScreen>
  );
}
