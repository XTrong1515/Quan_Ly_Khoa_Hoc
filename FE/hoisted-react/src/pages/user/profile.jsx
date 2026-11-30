import { useState, useRef, useId, Children, cloneElement, isValidElement } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Check, Upload, Trash2, User, KeyRound, ImageUp } from 'lucide-react';
import { toast } from 'sonner';
import { AccountShell } from '@/components/layout/account-shell.jsx';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { useAuth } from '@/store/auth';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

/* ── Schemas ─────────────────────────────────────────────────── */
const profileSchema = z.object({
  name:     z.string().min(2, 'Họ tên cần ít nhất 2 ký tự'),
  username: z
    .string()
    .regex(/^[a-z0-9_.]{3,30}$/, 'Tên đăng nhập: 3–30 ký tự, chỉ dùng a-z, 0-9, . hoặc _')
    .or(z.literal(''))
    .optional(),
  phone: z
    .string()
    .regex(/^[0-9+\-\s]{0,15}$/, 'Số điện thoại chỉ gồm chữ số, dấu + hoặc -, tối đa 15 ký tự')
    .or(z.literal(''))
    .optional(),
  bio: z.string().max(200, 'Giới thiệu tối đa 200 ký tự').optional(),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Nhập mật khẩu hiện tại'),
    newPassword: z
      .string()
      .min(8, 'Mật khẩu cần ít nhất 8 ký tự')
      .regex(/[A-Z]/, 'Mật khẩu cần ít nhất 1 chữ in hoa (A–Z)')
      .regex(/[0-9]/, 'Mật khẩu cần ít nhất 1 chữ số')
      .regex(/[^A-Za-z0-9]/, 'Mật khẩu cần ít nhất 1 ký tự đặc biệt (vd: ! @ #)'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Hai mật khẩu mới chưa giống nhau',
  });

/* ── Page ────────────────────────────────────────────────────── */
export default function ProfileSettingsPage() {
  return (
    <AccountShell title="Cài đặt tài khoản" desc="Hồ sơ, ảnh đại diện và bảo mật">
      <Seo title="Cài đặt tài khoản — LearningJS" />
      <div className="max-w-2xl flex flex-col gap-5">
        <AvatarSection />
        <InfoSection />
        <PasswordSection />
      </div>
    </AccountShell>
  );
}

/* Card header shared by the three settings sections */
function SectionHead({ icon: Icon, title, desc, aside }) {
  return (
    <div className="flex items-start justify-between gap-4 mb-5">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-sm border-2 border-edge bg-pop text-pop-ink grid place-items-center flex-shrink-0">
          <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
        </div>
        <div>
          <h2 className="font-display font-semibold text-[15px] leading-tight">{title}</h2>
          {desc && <p className="text-[12.5px] text-ink-3 mt-0.5">{desc}</p>}
        </div>
      </div>
      {aside}
    </div>
  );
}

/* ── Avatar ──────────────────────────────────────────────────── */
function AvatarSection() {
  const { user, updateUser } = useAuth();
  const fileRef    = useRef(null);
  const [uploading, setUploading] = useState(false);

  const avatarLabel = user?.name?.[0]?.toUpperCase() ?? '?';

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('avatar', file);
      const { data } = await api.post('/api/user/avatar', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      updateUser({ avatar: data.avatar });
      toast.success('Đã đổi ảnh đại diện');
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa tải ảnh lên được. Thử lại sau giây lát.'));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleRemove = async () => {
    try {
      await api.delete('/api/user/avatar');
      updateUser({ avatar: null });
      toast.success('Đã xóa ảnh đại diện');
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa xóa được ảnh đại diện. Thử lại sau giây lát.'));
    }
  };

  return (
    <div className="card p-6">
      <SectionHead icon={ImageUp} title="Ảnh đại diện" desc="Hiển thị trên hồ sơ và bình luận của bạn" />
      <div className="flex items-center gap-5">
        {/* Avatar preview */}
        {user?.avatar ? (
          <img
            src={user.avatar}
            alt={user.name}
            className="w-[62px] h-[62px] rounded-sm object-cover border-2 border-edge shrink-0"
          />
        ) : (
          <div
            className="w-[62px] h-[62px] rounded-sm border-2 border-edge grid place-items-center font-mono font-bold text-xl text-navy shrink-0"
            style={{ background: 'rgb(var(--pop))' }}
          >
            {avatarLabel}
          </div>
        )}

        <div>
          <p className="font-semibold text-ink text-[15px]">Ảnh đại diện</p>
          <p className="text-[12.5px] text-ink-3 mt-0.5">PNG / JPG / WebP, tối đa 2MB. Đề xuất 400×400.</p>
          <div className="flex gap-2 mt-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleFileChange}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Đang tải ảnh lên…' : 'Đổi ảnh'}
            </Button>
            {user?.avatar && (
              <Button
                variant="quiet"
                size="sm"
                onClick={handleRemove}
                className="flex items-center gap-1.5 text-danger hover:bg-danger/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xóa
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Thông tin cá nhân ───────────────────────────────────────── */
function InfoSection() {
  const { user, updateUser } = useAuth();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty, dirtyFields },
  } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name:     user?.name     || '',
      username: user?.username || '',
      phone:    user?.phone    || '',
      bio:      user?.bio      || '',
    },
  });

  const dirtyCount = Object.keys(dirtyFields).length;

  const onSubmit = async (data) => {
    try {
      const { data: res } = await api.put('/api/user/profile', {
        name:     data.name,
        username: data.username || null,
        phone:    data.phone    || null,
        bio:      data.bio      || null,
      });
      updateUser(res.user);
      reset({
        name:     res.user.name     || '',
        username: res.user.username || '',
        phone:    res.user.phone    || '',
        bio:      res.user.bio      || '',
      });
      toast.success('Đã lưu thông tin cá nhân');
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa lưu được thông tin. Thử lại sau giây lát.'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="card p-6">
        <SectionHead
          icon={User}
          title="Thông tin cá nhân"
          desc="Hồ sơ public của bạn"
          aside={dirtyCount > 0 && (
            <span className="font-mono text-[11.5px] text-warn whitespace-nowrap">
              ● {dirtyCount} thay đổi chưa lưu
            </span>
          )}
        />

        {/* 2-column grid: name / username, email / phone */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Họ và tên" error={errors.name?.message}>
            <input
              {...register('name')}
              autoComplete="name"
              className="input h-[42px] text-sm"
              placeholder="vd: Nguyễn Văn An"
            />
          </Field>

          <Field label="Tên đăng nhập" error={errors.username?.message}>
            <input
              {...register('username')}
              autoComplete="username"
              className="input h-[42px] text-sm font-mono"
              placeholder="vd: @ten.cua.ban"
            />
          </Field>

          <Field label="Email">
            <input
              value={user?.email || ''}
              readOnly
              autoComplete="email"
              className="input h-[42px] text-sm opacity-50 cursor-not-allowed"
            />
          </Field>

          <Field label="Số điện thoại" error={errors.phone?.message}>
            <input
              {...register('phone')}
              type="tel"
              autoComplete="tel"
              className="input h-[42px] text-sm"
              placeholder="vd: 0912 345 678"
            />
          </Field>
        </div>

        {/* Bio — full width */}
        <div className="mt-4">
          <Field label="Giới thiệu" error={errors.bio?.message}>
            <textarea
              {...register('bio')}
              className="input py-2.5 h-auto text-sm resize-none"
              rows={3}
              placeholder="vd: Frontend dev, đang học sâu về async và event loop"
            />
          </Field>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-2 mt-6">
          <Button
            type="button"
            variant="ghost"
            onClick={() => reset()}
            disabled={!isDirty}
          >
            Hủy
          </Button>
          <Button type="submit" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? 'Đang lưu…' : 'Lưu thay đổi'}
          </Button>
        </div>
      </div>
    </form>
  );
}

/* ── Đổi mật khẩu ────────────────────────────────────────────── */
function PasswordSection() {
  const [showCur, setShowCur] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showCon, setShowCon] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(passwordSchema) });

  const newPw = watch('newPassword') || '';

  const onSubmit = async (data) => {
    try {
      await api.put('/api/user/password', {
        currentPassword: data.currentPassword,
        newPassword:     data.newPassword,
      });
      toast.success('Đã đổi mật khẩu. Các thiết bị khác sẽ phải đăng nhập lại.');
      reset();
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa đổi được mật khẩu. Thử lại sau giây lát.'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="card p-6">
        <SectionHead icon={KeyRound} title="Đổi mật khẩu" desc="Các thiết bị khác sẽ bị đăng xuất sau khi đổi" />

        {/* Mật khẩu hiện tại — full width */}
        <Field label="Mật khẩu hiện tại" error={errors.currentPassword?.message}>
          <div className="relative">
            <input
              {...register('currentPassword')}
              type={showCur ? 'text' : 'password'}
              className="input h-[42px] text-sm pr-10 font-mono"
              placeholder="••••••••"
              autoComplete="current-password"
            />
            <PwToggle show={showCur} onToggle={() => setShowCur((v) => !v)} />
          </div>
        </Field>

        {/* Mật khẩu mới + xác nhận — 2 cột */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <Field label="Mật khẩu mới" error={errors.newPassword?.message}>
            <div className="relative">
              <input
                {...register('newPassword')}
                type={showNew ? 'text' : 'password'}
                className="input h-[42px] text-sm pr-10 font-mono"
                placeholder="••••••••"
                autoComplete="new-password"
              />
              <PwToggle show={showNew} onToggle={() => setShowNew((v) => !v)} />
            </div>
          </Field>

          <Field label="Xác nhận mật khẩu mới" error={errors.confirmPassword?.message}>
            <div className="relative">
              <input
                {...register('confirmPassword')}
                type={showCon ? 'text' : 'password'}
                className="input h-[42px] text-sm pr-10 font-mono"
                placeholder="••••••••"
                autoComplete="new-password"
              />
              <PwToggle show={showCon} onToggle={() => setShowCon((v) => !v)} />
            </div>
          </Field>
        </div>

        {/* Password requirements */}
        {newPw && (
          <div className="mt-3">
            <p className="eyebrow mb-2">// Yêu cầu</p>
            <PwReqs password={newPw} />
          </div>
        )}

        <div className="flex justify-end mt-6">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Đang lưu…' : 'Đổi mật khẩu'}
          </Button>
        </div>
      </div>
    </form>
  );
}


/* ── Shared helpers ──────────────────────────────────────────── */
const FORM_CONTROLS = new Set(['input', 'textarea', 'select']);

/** Gắn id / aria-* vào ô nhập đầu tiên trong children (ô có thể nằm trong div bọc, vd ô mật khẩu + nút hiện). */
function attachToControl(children, props, state = { done: false }) {
  return Children.map(children, (child) => {
    if (state.done || !isValidElement(child)) return child;
    if (FORM_CONTROLS.has(child.type)) { state.done = true; return cloneElement(child, props); }
    if (child.props?.children) return cloneElement(child, undefined, attachToControl(child.props.children, props, state));
    return child;
  });
}

/**
 * Nhãn gắn với ô nhập (htmlFor + id) và lỗi gắn qua aria-describedby: trình đọc màn hình đọc
 * "Họ và tên, ô nhập, Họ tên cần ít nhất 2 ký tự" thay vì chỉ đọc placeholder.
 */
function Field({ label, hint, error, children }) {
  const id = useId();
  const errorId = `${id}-error`;
  const control = attachToControl(children, {
    id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? errorId : undefined,
  });
  return (
    <div>
      <div className="flex justify-between mb-1.5">
        <label htmlFor={id} className="font-mono text-[12.5px] font-medium text-ink-2">{label}</label>
        {hint && <span className="font-mono text-[11.5px] text-ink-3">{hint}</span>}
      </div>
      {control}
      {error && <p id={errorId} className="mt-1 text-xs text-danger font-mono">{error}</p>}
    </div>
  );
}

function PwToggle({ show, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
      className="absolute right-2 top-2 w-7 h-[26px] grid place-items-center text-ink-3 hover:text-ink"
    >
      {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );
}

const PW_REQS = [
  { label: '≥ 8 ký tự',        test: (pw) => pw.length >= 8 },
  { label: '1 chữ in hoa',     test: (pw) => /[A-Z]/.test(pw) },
  { label: '1 số',             test: (pw) => /[0-9]/.test(pw) },
  { label: '1 ký tự đặc biệt', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

function PwReqs({ password }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
      {PW_REQS.map((r) => {
        const ok = r.test(password);
        return (
          <span
            key={r.label}
            className={cn('flex items-center gap-1.5 font-mono text-[11px]', ok ? 'text-success' : 'text-ink-3')}
          >
            <span className={cn('w-3.5 h-3.5 rounded-full grid place-items-center shrink-0', ok ? 'bg-success' : 'border-2 border-edge')}>
              {ok && <Check className="w-2 h-2 text-navy" strokeWidth={4} />}
            </span>
            {r.label}
          </span>
        );
      })}
    </div>
  );
}
