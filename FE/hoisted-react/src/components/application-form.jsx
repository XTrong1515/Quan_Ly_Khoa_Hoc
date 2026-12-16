import { useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { FileText, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

const CV_MAX_MB = 5;
const BIO_MIN = 50;

/** Khớp luật kiểm tra ở applicationController.parseApplication. */
const RULES = {
  headline: { min: 10, short: 'Viết ít nhất 10 ký tự, ví dụ vị trí và số năm kinh nghiệm.' },
  expertise: { min: 3, short: 'Ghi ít nhất một chủ đề bạn dạy được.' },
  bio: { min: BIO_MIN, short: `Viết ít nhất ${BIO_MIN} ký tự để người duyệt hiểu kinh nghiệm của bạn.` },
};

function validate(form) {
  const errors = {};
  for (const [key, rule] of Object.entries(RULES)) {
    if (form[key].trim().length < rule.min) errors[key] = rule.short;
  }
  const url = form.portfolioUrl.trim();
  if (url && !/^https?:\/\/\S+\.\S+$/i.test(url)) errors.portfolioUrl = 'Link cần bắt đầu bằng http:// hoặc https://';
  return errors;
}

const cvProblem = (file) => {
  if (!/\.pdf$/i.test(file.name)) return 'Chỉ nhận file PDF. Nếu CV là Word, hãy xuất sang PDF trước.';
  if (file.size > CV_MAX_MB * 1024 * 1024) return `File nặng ${(file.size / 1024 / 1024).toFixed(1)} MB, tối đa ${CV_MAX_MB} MB.`;
  return null;
};

function Field({ label, optional, hint, error, children }) {
  const id = useId();
  const note = error || hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-medium text-ink">
        {label}{optional && <span className="font-normal text-ink-3"> (không bắt buộc)</span>}
      </label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': note ? `${id}-note` : undefined,
        className: cn('field py-2.5 text-[14px]', error && 'border-danger'),
      })}
      {note && <p id={`${id}-note`} className={cn('mt-1.5 text-[12px]', error ? 'text-danger' : 'text-ink-3')}>{note}</p>}
    </div>
  );
}

function Section({ title, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t border-line pt-6 first:border-0 first:pt-0">
      <h2 id={id} className="mb-4 font-display text-[17px] font-semibold text-ink">{title}</h2>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** Ô chọn CV: bấm hoặc kéo thả. `saved` = tên CV của đơn trước, gửi lại được mà không cần chọn lại. */
function CvPicker({ file, saved, error, onPick, onClear }) {
  const input = useRef(null);
  const id = useId();
  const [over, setOver] = useState(false);
  const name = file?.name ?? saved;
  const take = (f) => { if (f) onPick(f); };

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-medium text-ink">CV <span className="font-normal text-ink-3">(không bắt buộc)</span></label>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
        className={cn('flex flex-wrap items-center gap-3 rounded-sm border border-dashed border-edge p-4 transition-colors focus-within:border-accent',
          over && 'border-accent bg-accent/5', error && 'border-danger')}
      >
        {/* Đặt lại value để chọn lại cùng một file vẫn có sự kiện change */}
        <input ref={input} id={id} type="file" accept="application/pdf,.pdf" className="sr-only" aria-describedby={`${id}-note`}
          onChange={(e) => { take(e.target.files[0]); e.target.value = ''; }} />
        {name ? (
          <>
            <FileText className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium text-ink">{name}</p>
              <p className="text-[12px] text-ink-3">{file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : 'CV từ đơn trước'}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => input.current.click()}>Đổi file</Button>
            <button type="button" onClick={onClear} aria-label="Bỏ CV" className="grid h-8 w-8 cursor-pointer place-items-center rounded-sm text-ink-3 hover:bg-bg-2 hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <>
            <p className="min-w-[180px] flex-1 text-[13px] text-ink-2">Kéo file PDF vào đây, hoặc chọn từ máy.</p>
            <Button type="button" size="sm" variant="ghost" onClick={() => input.current.click()}><Upload className="h-3.5 w-3.5" aria-hidden="true" /> Chọn file PDF</Button>
          </>
        )}
      </div>
      <p id={`${id}-note`} role={error ? 'alert' : undefined} className={cn('mt-1.5 text-[12px]', error ? 'text-danger' : 'text-ink-3')}>
        {error || `PDF, tối đa ${CV_MAX_MB} MB. Chỉ bạn và quản trị viên duyệt đơn xem được.`}
      </p>
    </div>
  );
}

/** Đơn đăng ký làm giảng viên. `previous` = đơn bị từ chối gần nhất, điền sẵn để chỉ phải sửa chỗ thiếu. */
export function ApplicationForm({ previous, onSubmitted }) {
  const [form, setForm] = useState(() => ({
    headline: previous?.headline ?? '', expertise: previous?.expertise ?? '', bio: previous?.bio ?? '',
    portfolioUrl: previous?.portfolioUrl ?? '', courseIdea: previous?.courseIdea ?? '',
  }));
  const [touched, setTouched] = useState({});
  const [cv, setCv] = useState(null);
  const [savedCv, setSavedCv] = useState(previous?.cvName ?? null);
  const [cvError, setCvError] = useState(null);
  const formRef = useRef(null);

  const errors = validate(form);
  const shown = (key) => (touched[key] ? errors[key] : undefined);
  const bioLength = form.bio.trim().length;
  const bind = (key) => ({
    name: key,
    value: form[key],
    onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })),
    onBlur: () => form[key].trim() && setTouched((t) => ({ ...t, [key]: true })),
  });

  const submit = useMutation({
    mutationFn: () => {
      const body = new FormData();
      for (const [key, value] of Object.entries(form)) body.append(key, value.trim());
      if (cv) body.append('cv', cv);
      else if (savedCv) body.append('keepCv', 'true');
      return api.post('/api/instructor-applications', body, { timeout: 60_000 }); // 5 MB trên mạng chậm lâu hơn 10 giây mặc định
    },
    onSuccess: () => { toast.success('Đã gửi đơn. Bạn sẽ nhận thông báo khi có kết quả duyệt.'); onSubmitted(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa gửi được đơn đăng ký. Thử lại sau giây lát.')),
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    const [first] = Object.keys(errors);
    if (first) {
      setTouched({ headline: true, expertise: true, bio: true, portfolioUrl: true });
      formRef.current.elements[first].focus();
      return;
    }
    submit.mutate();
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="card space-y-7 p-5 sm:p-7">
      <Section title="Về bạn">
        <Field label="Chức danh" hint="Hiện dưới tên bạn trên trang khóa học." error={shown('headline')}>
          {(p) => <input {...p} {...bind('headline')} maxLength={255} placeholder="vd: Frontend Engineer, 5 năm làm React" />}
        </Field>
        <Field label="Chủ đề bạn dạy được" error={shown('expertise')}>
          {(p) => <input {...p} {...bind('expertise')} maxLength={255} placeholder="vd: JavaScript, React, Node.js" />}
        </Field>
        <Field label="Kinh nghiệm" error={shown('bio')}
          hint={`Công việc, dự án, đã từng dạy ở đâu.${bioLength < BIO_MIN ? ` Tối thiểu ${BIO_MIN} ký tự (đang có ${bioLength}).` : ''}`}>
          {(p) => <textarea {...p} {...bind('bio')} rows={6} maxLength={3000} className={cn(p.className, 'resize-y')} />}
        </Field>
      </Section>

      <Section title="Hồ sơ năng lực">
        <CvPicker file={cv} saved={savedCv} error={cvError}
          onPick={(f) => { const problem = cvProblem(f); setCvError(problem); if (!problem) setCv(f); }}
          onClear={() => { setCvError(null); if (cv) setCv(null); else setSavedCv(null); }} />
        <Field label="Link GitHub, LinkedIn hoặc portfolio" optional error={shown('portfolioUrl')}>
          {(p) => <input {...p} {...bind('portfolioUrl')} type="url" maxLength={500} placeholder="https://github.com/…" />}
        </Field>
      </Section>

      <Section title="Khóa học đầu tiên">
        <Field label="Bạn muốn dạy gì" optional hint="Học viên là ai, học xong làm được gì. Phác ý chính là đủ.">
          {(p) => <textarea {...p} {...bind('courseIdea')} rows={4} maxLength={2000} className={cn(p.className, 'resize-y')} />}
        </Field>
      </Section>

      <div className="flex flex-wrap items-center justify-end gap-4 border-t border-line pt-5">
        <p className="min-w-[200px] flex-1 text-[13px] text-ink-3">Tài khoản ngân hàng nhận doanh thu được khai báo sau khi đơn được duyệt.</p>
        <Button type="submit" disabled={submit.isPending}>{submit.isPending ? 'Đang gửi…' : 'Gửi đơn đăng ký'}</Button>
      </div>
    </form>
  );
}
