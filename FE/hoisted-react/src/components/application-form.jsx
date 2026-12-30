import { useEffect, useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Notice } from '@/components/ui/notice.jsx';
import { ApplicationSheet } from '@/components/application-sheet.jsx';
import { CvPicker } from '@/components/cv-picker.jsx';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';
import { askConfirm } from '@/lib/confirm';
import {
  BIO_MIN, CV_MAX, LINKS, SKILL_LEVELS, cvProblem, emptyCertificate, emptyEducation, emptyExperience, formToProfile, profileToForm, setCurrentJob, THIS_MONTH,
  validateStep,
} from '@/lib/instructor-cv';

const STEPS = [
  ['personal', 'Thông tin cá nhân'],
  ['background', 'Kinh nghiệm & học vấn'],
  ['skills', 'Kỹ năng & chứng chỉ'],
  ['about', 'Giới thiệu & liên kết'],
  ['review', 'Khóa học & gửi đơn'],
];
const draftKey = (userId) => `hoisted.application.draft.${userId}`;

/** Đặt giá trị theo đường dẫn "profile.experience.0.company" (không sửa object cũ). */
function setPath(obj, path, value) {
  const [head, ...rest] = path.split('.');
  if (!rest.length) return Array.isArray(obj) ? obj.map((x, i) => (i === Number(head) ? value : x)) : { ...obj, [head]: value };
  const child = setPath(obj[head], rest.join('.'), value);
  return Array.isArray(obj) ? obj.map((x, i) => (i === Number(head) ? child : x)) : { ...obj, [head]: child };
}
const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

function Field({ label, optional, required, hint, error, className, children }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-medium text-ink">
        {label}{required && <span className="text-danger" aria-hidden="true"> *</span>}
        {optional && <span className="font-normal text-ink-3"> (không bắt buộc)</span>}
      </label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-required': required || undefined,
        'aria-describedby': note ? `${id}-note` : undefined,
        className: cn('field py-2.5 text-[14px]', error && 'border-danger'),
      })}
      {note && <p id={`${id}-note`} className={cn('mt-1.5 text-[12px]', error ? 'text-danger' : 'text-ink-3')}>{note}</p>}
    </div>
  );
}

/** Thẻ một mục lặp lại (một công việc, một trường học…) có nút xóa. */
function ItemCard({ title, onRemove, children }) {
  return (
    <div className="rounded-sm border border-edge bg-bg p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink-2">{title}</p>
        <button type="button" onClick={onRemove} aria-label={`Xóa ${title.toLowerCase()}`}
          className="grid h-8 w-8 place-items-center rounded-sm text-ink-3 hover:bg-danger/10 hover:text-danger">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function AddButton({ onClick, disabled, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-dashed border-edge py-2.5 text-[13px] font-medium text-ink-2 hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50">
      <Plus className="h-4 w-4" aria-hidden="true" /> {children}
    </button>
  );
}

function Stepper({ step, done, onGo }) {
  return (
    <ol className="grid grid-cols-5 gap-1.5" aria-label="Các bước điền đơn">
      {STEPS.map(([key, label], i) => {
        const active = i === step;
        const reachable = i <= done + 1;
        return (
          <li key={key}>
            <button type="button" onClick={() => reachable && onGo(i)} disabled={!reachable} aria-current={active ? 'step' : undefined}
              className={cn('w-full text-left disabled:cursor-not-allowed', reachable && !active && 'hover:opacity-80')}>
              <span className={cn('block h-1 rounded-full', i <= done ? 'bg-accent' : active ? 'bg-accent/50' : 'bg-line')} />
              <span className={cn('mt-2 flex items-center gap-1 text-[12px] leading-tight', active ? 'font-semibold text-ink' : 'text-ink-3')}>
                {i <= done && !active && <Check className="h-3 w-3 shrink-0 text-accent" aria-hidden="true" />}
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden">{i + 1}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const initialForm = (previous) => ({
  headline: previous?.headline ?? '', expertise: previous?.expertise ?? '', bio: previous?.bio ?? '',
  courseIdea: previous?.courseIdea ?? '',
  profile: (() => {
    const p = profileToForm(previous?.profile);
    // Đơn cũ (trước khi có CV có cấu trúc) chỉ có một link portfolio
    if (!previous?.profile && previous?.portfolioUrl) p.links.website = previous.portfolioUrl;
    return p;
  })(),
});

/**
 * Đơn đăng ký làm giảng viên dạng CV nhiều bước. `previous` = đơn bị từ chối / đã thu hồi gần nhất, điền sẵn để chỉ phải sửa chỗ thiếu.
 * Bản đang điền dở được lưu trên máy (localStorage) — tải lại trang không mất. File CV thì phải chọn lại.
 */
export function ApplicationForm({ previous, onSubmitted }) {
  const user = useAuth((s) => s.user);
  const userId = user?.id;
  const [draft] = useState(() => {
    try { return JSON.parse(localStorage.getItem(draftKey(userId)) ?? 'null')?.form ?? null; } catch { return null; } // bản nháp hỏng → bắt đầu lại
  });
  const [restored, setRestored] = useState(Boolean(draft));
  const [form, setForm] = useState(() => draft ?? initialForm(previous));
  const [step, setStep] = useState(0);
  // Đã điền đủ từ trước thì nhảy thẳng được tới bước cần sửa hoặc bước gửi
  const [done, setDone] = useState(() => {
    const missing = STEPS.findIndex(([name]) => Object.keys(validateStep(name, form)).length);
    return missing === -1 ? STEPS.length - 2 : missing - 1;
  });
  const [errors, setErrors] = useState({});
  const [cv, setCv] = useState(null);
  const [savedCv, setSavedCv] = useState(previous?.cvName ?? null);
  const [cvError, setCvError] = useState(null);
  const [skillName, setSkillName] = useState('');
  const [skillLevel, setSkillLevel] = useState('good');
  const top = useRef(null);
  const p = form.profile;

  useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(draftKey(userId), JSON.stringify({ form, at: Date.now() })); } catch { /* đầy bộ nhớ: bỏ qua */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [form, userId]);

  const set = (path, value) => {
    setForm((f) => setPath(f, path, value));
    if (errors[path]) setErrors((e) => { const { [path]: _drop, ...rest } = e; return rest; });
  };
  const bind = (path) => ({ value: getPath(form, path) ?? '', onChange: (e) => set(path, e.target.value) });
  const err = (path) => errors[path];
  const list = (key) => p[key];
  const addItem = (key, item) => set(`profile.${key}`, [...list(key), item]);
  const removeItem = (key, i) => {
    set(`profile.${key}`, list(key).filter((_, idx) => idx !== i));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith(`profile.${key}.`))));
  };

  /** Chỉ một công việc hiện tại: tích công việc này thì công việc cũ cần tháng kết thúc, báo ngay dưới ô đó. */
  const setCurrent = (i, checked) => {
    const { experience, ended } = setCurrentJob(p.experience, i, checked);
    set('profile.experience', experience);
    setErrors((e) => {
      const rest = Object.fromEntries(Object.entries(e).filter(([k]) => !/^profile\.experience\.\d+\.to$/.test(k)));
      if (ended === -1) return rest;
      const name = experience[i].company.trim();
      return { ...rest, [`profile.experience.${ended}.to`]: `Bạn vừa chọn đang làm ở ${name ? `"${name}"` : `công việc ${i + 1}`}. Chọn tháng kết thúc cho công việc này.` };
    });
  };

  const goTo = (i) => { setStep(i); setErrors({}); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const next = () => {
    const found = validateStep(STEPS[step][0], form);
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => top.current?.parentElement?.querySelector('[aria-invalid="true"], [data-error]')?.focus?.());
      return;
    }
    setDone((d) => Math.max(d, step));
    goTo(step + 1);
  };

  const addSkill = () => {
    const name = skillName.trim();
    if (!name) return;
    if (p.skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) { setErrors({ 'profile.skills': `Đã có kỹ năng "${name}"` }); return; }
    addItem('skills', { name: name.slice(0, 50), level: skillLevel });
    setSkillName('');
    setErrors((e) => { const { 'profile.skills': _drop, ...rest } = e; return rest; });
  };

  const submit = useMutation({
    mutationFn: () => {
      const profile = formToProfile(p);
      const body = new FormData();
      body.append('headline', form.headline.trim());
      body.append('expertise', form.expertise.trim());
      body.append('bio', form.bio.trim());
      body.append('courseIdea', form.courseIdea.trim());
      body.append('portfolioUrl', profile.links.website || profile.links.github || profile.links.linkedin || '');
      body.append('profile', JSON.stringify(profile));
      if (cv) body.append('cv', cv);
      else if (savedCv) body.append('keepCv', 'true');
      return api.post('/api/instructor-applications', body, { timeout: 60_000 }); // 5 MB trên mạng chậm lâu hơn 10 giây mặc định
    },
    onSuccess: () => {
      localStorage.removeItem(draftKey(userId));
      toast.success('Đã gửi đơn. Bạn sẽ nhận thông báo khi có kết quả duyệt.');
      onSubmitted();
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (STEPS[step][0] !== 'review') { next(); return; }
    // Kiểm tra lại cả đơn: có thể đã quay lại sửa bước trước
    const bad = STEPS.findIndex(([key]) => Object.keys(validateStep(key, form)).length);
    if (bad >= 0 && bad < step) { setErrors(validateStep(STEPS[bad][0], form)); setStep(bad); return; }
    submit.mutate();
  };

  const restart = async () => {
    if (!(await askConfirm({ title: 'Điền lại từ đầu?', body: 'Bản đang điền dở sẽ bị xóa.', confirmLabel: 'Xóa và điền lại' }))) return;
    localStorage.removeItem(draftKey(userId));
    setForm(initialForm(previous)); setRestored(false); setDone(-1); goTo(0);
  };

  const preview = formToProfile(p);
  const key = STEPS[step][0];

  return (
    <form onSubmit={handleSubmit} noValidate className="card space-y-6 p-5 sm:p-7">
      <div ref={top} className="scroll-mt-24">
        <Stepper step={step} done={done} onGo={goTo} />
      </div>
      {restored && (
        <Notice action={<button type="button" onClick={restart} className="font-medium text-accent hover:underline">Bắt đầu lại</button>}>
          Đã khôi phục đơn bạn đang điền dở trên máy này.
        </Notice>
      )}

      <h2 className="font-display text-[19px] font-semibold text-ink">
        <span className="mr-2 font-mono text-[13px] text-ink-3">{step + 1}/{STEPS.length}</span>{STEPS[step][1]}
      </h2>

      {key === 'personal' && (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Họ và tên" required error={err('profile.fullName')}>
            {(a) => <input {...a} {...bind('profile.fullName')} maxLength={100} autoComplete="name" />}
          </Field>
          <Field label="Số điện thoại" required error={err('profile.phone')} hint="Chỉ quản trị viên thấy, để liên hệ khi duyệt đơn.">
            {(a) => <input {...a} {...bind('profile.phone')} type="tel" inputMode="tel" maxLength={20} autoComplete="tel" placeholder="0912 345 678" />}
          </Field>
          <Field label="Năm sinh" optional error={err('profile.birthYear')}>
            {(a) => <input {...a} {...bind('profile.birthYear')} type="number" inputMode="numeric" min={1940} max={new Date().getFullYear() - 15} placeholder="1995" />}
          </Field>
          <Field label="Tỉnh / thành phố" optional>
            {(a) => <input {...a} {...bind('profile.location')} maxLength={100} placeholder="Hà Nội" />}
          </Field>
          <Field label="Chức danh" required className="sm:col-span-2" hint="Hiện dưới tên bạn trên trang khóa học." error={err('headline')}>
            {(a) => <input {...a} {...bind('headline')} maxLength={255} placeholder="vd: Frontend Engineer, 5 năm làm React" />}
          </Field>
          <Field label="Chủ đề bạn dạy được" required className="sm:col-span-2" error={err('expertise')}>
            {(a) => <input {...a} {...bind('expertise')} maxLength={255} placeholder="vd: JavaScript, React, Node.js" />}
          </Field>
        </div>
      )}

      {key === 'background' && (
        <div className="space-y-6">
          {err('profile.background') && <div data-error tabIndex={-1}><Notice tone="danger" live="alert">{err('profile.background')}</Notice></div>}
          <section className="space-y-3">
            <h3 className="text-[15px] font-semibold text-ink">Kinh nghiệm làm việc</h3>
            {p.experience.length > 1 && <p className="text-[13px] text-ink-3">Chỉ một công việc được chọn là &quot;Đang làm ở đây&quot;. Các công việc trước đó cần tháng kết thúc.</p>}
            {p.experience.map((x, i) => {
              const k = `profile.experience.${i}`;
              return (
                <ItemCard key={i} title={`Công việc ${i + 1}`} onRemove={() => removeItem('experience', i)}>
                  <Field label="Công ty / tổ chức" required error={err(`${k}.company`)}>{(a) => <input {...a} {...bind(`${k}.company`)} maxLength={150} />}</Field>
                  <Field label="Vị trí" required error={err(`${k}.position`)}>{(a) => <input {...a} {...bind(`${k}.position`)} maxLength={150} placeholder="Frontend Developer" />}</Field>
                  <Field label="Từ tháng" required error={err(`${k}.from`)}>{(a) => <input {...a} {...bind(`${k}.from`)} type="month" max={THIS_MONTH} />}</Field>
                  <div>
                    <Field label="Đến tháng" required={!x.current} error={err(`${k}.to`)}>
                      {(a) => <input {...a} {...bind(`${k}.to`)} type="month" min={x.from || undefined} max={THIS_MONTH} disabled={x.current} className={cn(a.className, x.current && 'opacity-50')} />}
                    </Field>
                    <label className="mt-1.5 inline-flex items-center gap-2 text-[13px] text-ink-2">
                      <input type="checkbox" checked={x.current} onChange={(e) => setCurrent(i, e.target.checked)}
                        className="accent-[rgb(var(--accent))]" /> Đang làm ở đây
                    </label>
                  </div>
                  <Field label="Mô tả công việc" optional className="sm:col-span-2" hint="Dự án tiêu biểu, công nghệ dùng, thành tích.">
                    {(a) => <textarea {...a} {...bind(`${k}.description`)} rows={3} maxLength={1000} className={cn(a.className, 'resize-y')} />}
                  </Field>
                </ItemCard>
              );
            })}
            <AddButton onClick={() => addItem('experience', emptyExperience())} disabled={p.experience.length >= CV_MAX.experience}>Thêm kinh nghiệm làm việc</AddButton>
          </section>
          <section className="space-y-3">
            <h3 className="text-[15px] font-semibold text-ink">Học vấn</h3>
            {p.education.map((x, i) => {
              const k = `profile.education.${i}`;
              return (
                <ItemCard key={i} title={`Trường ${i + 1}`} onRemove={() => removeItem('education', i)}>
                  <Field label="Trường" required className="sm:col-span-2" error={err(`${k}.school`)}>{(a) => <input {...a} {...bind(`${k}.school`)} maxLength={150} />}</Field>
                  <Field label="Bằng cấp" optional>{(a) => <input {...a} {...bind(`${k}.degree`)} maxLength={100} placeholder="Cử nhân, Kỹ sư…" />}</Field>
                  <Field label="Chuyên ngành" optional>{(a) => <input {...a} {...bind(`${k}.major`)} maxLength={150} />}</Field>
                  <Field label="Năm bắt đầu" optional error={err(`${k}.from`)}>{(a) => <input {...a} {...bind(`${k}.from`)} type="number" inputMode="numeric" placeholder="2015" />}</Field>
                  <Field label="Năm tốt nghiệp" optional error={err(`${k}.to`)} hint="Để trống nếu đang học.">{(a) => <input {...a} {...bind(`${k}.to`)} type="number" inputMode="numeric" placeholder="2019" />}</Field>
                </ItemCard>
              );
            })}
            <AddButton onClick={() => addItem('education', emptyEducation())} disabled={p.education.length >= CV_MAX.education}>Thêm học vấn</AddButton>
          </section>
        </div>
      )}

      {key === 'skills' && (
        <div className="space-y-6">
          <section className="space-y-3">
            <h3 className="text-[15px] font-semibold text-ink">Kỹ năng <span className="text-danger" aria-hidden="true">*</span></h3>
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-[200px] flex-1 text-[13px] text-ink-2">Tên kỹ năng
                <input value={skillName} onChange={(e) => setSkillName(e.target.value)} maxLength={50} placeholder="vd: React, Node.js, SQL"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }}
                  aria-invalid={Boolean(err('profile.skills'))} className={cn('field mt-1 py-2.5 text-[14px]', err('profile.skills') && 'border-danger')} />
              </label>
              <label className="text-[13px] text-ink-2">Mức độ
                <select value={skillLevel} onChange={(e) => setSkillLevel(e.target.value)} className="field mt-1 py-2.5 text-[14px]">
                  {SKILL_LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <Button type="button" variant="ghost" onClick={addSkill} disabled={!skillName.trim() || p.skills.length >= CV_MAX.skills}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Thêm
              </Button>
            </div>
            {err('profile.skills') && <p role="alert" className="text-[12px] text-danger">{err('profile.skills')}</p>}
            {p.skills.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {p.skills.map((s, i) => (
                  <li key={s.name} className="flex items-center gap-1 rounded-sm border border-edge bg-bg py-1 pl-2.5 pr-1 text-[13px] text-ink">
                    {s.name}
                    <select aria-label={`Mức độ ${s.name}`} value={s.level} onChange={(e) => set(`profile.skills.${i}.level`, e.target.value)}
                      className="bg-transparent text-[12px] text-ink-3 focus:outline-none">
                      {SKILL_LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    <button type="button" onClick={() => removeItem('skills', i)} aria-label={`Xóa kỹ năng ${s.name}`} className="grid h-6 w-6 place-items-center rounded-sm text-ink-3 hover:text-danger">
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-3">
            <h3 className="text-[15px] font-semibold text-ink">Chứng chỉ <span className="text-[13px] font-normal text-ink-3">(không bắt buộc)</span></h3>
            {p.certificates.map((c, i) => {
              const k = `profile.certificates.${i}`;
              return (
                <ItemCard key={i} title={`Chứng chỉ ${i + 1}`} onRemove={() => removeItem('certificates', i)}>
                  <Field label="Tên chứng chỉ" required className="sm:col-span-2" error={err(`${k}.name`)}>{(a) => <input {...a} {...bind(`${k}.name`)} maxLength={150} placeholder="AWS Certified Developer" />}</Field>
                  <Field label="Nơi cấp" optional>{(a) => <input {...a} {...bind(`${k}.issuer`)} maxLength={150} />}</Field>
                  <Field label="Năm cấp" optional error={err(`${k}.year`)}>{(a) => <input {...a} {...bind(`${k}.year`)} type="number" inputMode="numeric" />}</Field>
                  <Field label="Link xác minh" optional className="sm:col-span-2" error={err(`${k}.url`)}>{(a) => <input {...a} {...bind(`${k}.url`)} type="url" maxLength={500} placeholder="https://…" />}</Field>
                </ItemCard>
              );
            })}
            <AddButton onClick={() => addItem('certificates', emptyCertificate())} disabled={p.certificates.length >= CV_MAX.certificates}>Thêm chứng chỉ</AddButton>
          </section>
        </div>
      )}

      {key === 'about' && (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Giới thiệu bản thân" required className="sm:col-span-2" error={err('bio')}
            hint={`Hiện trên trang giảng viên. Bạn là ai, thế mạnh gì, vì sao muốn dạy. Tối thiểu ${BIO_MIN} ký tự.`}>
            {(a) => <textarea {...a} {...bind('bio')} rows={5} maxLength={3000} className={cn(a.className, 'resize-y')} />}
          </Field>
          <Field label="Kinh nghiệm giảng dạy" optional className="sm:col-span-2" hint="Đã dạy / mentor ở đâu, cho bao nhiêu người, khóa nào.">
            {(a) => <textarea {...a} {...bind('profile.teaching')} rows={3} maxLength={2000} className={cn(a.className, 'resize-y')} />}
          </Field>
          {LINKS.map(([k, label, ph]) => (
            <Field key={k} label={label} optional error={err(`profile.links.${k}`)}>
              {(a) => <input {...a} {...bind(`profile.links.${k}`)} type="url" maxLength={500} placeholder={ph} />}
            </Field>
          ))}
        </div>
      )}

      {key === 'review' && (
        <div className="space-y-6">
          <Field label="Khóa học đầu tiên bạn muốn dạy" optional hint="Học viên là ai, học xong làm được gì. Phác ý chính là đủ.">
            {(a) => <textarea {...a} {...bind('courseIdea')} rows={4} maxLength={2000} className={cn(a.className, 'resize-y')} />}
          </Field>
          <section>
            <h3 className="text-[15px] font-semibold text-ink">Hồ sơ người duyệt sẽ thấy</h3>
            <p className="mb-3 mt-1 text-[13px] text-ink-3">Cần sửa chỗ nào, bấm vào bước tương ứng ở đầu form.</p>
            <ApplicationSheet name={user?.name} email={user?.email} avatar={user?.avatar}
              application={{ headline: form.headline, expertise: form.expertise, bio: form.bio, courseIdea: form.courseIdea, profile: preview }} />
            <p className="mt-3 text-[12px] text-ink-3">Khi đơn được duyệt, kinh nghiệm, học vấn, kỹ năng, chứng chỉ và liên kết hiện trên trang giảng viên của bạn. Số điện thoại, năm sinh và nơi ở thì không.</p>
          </section>
          <CvPicker file={cv} saved={savedCv} error={cvError}
            onPick={(f) => { const problem = cvProblem(f); setCvError(problem); if (!problem) setCv(f); }}
            onClear={() => { setCvError(null); if (cv) setCv(null); else setSavedCv(null); }} />
          {submit.isError && <Notice tone="danger" live="alert">{apiMessage(submit.error, 'Chưa gửi được đơn đăng ký. Thử lại sau giây lát.')}</Notice>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-5">
        <p className="min-w-[200px] flex-1 text-[13px] text-ink-3">
          {key === 'review' ? 'Tài khoản ngân hàng nhận doanh thu được khai báo sau khi đơn được duyệt.' : 'Mục có dấu * là bắt buộc. Bản đang điền được tự lưu trên máy này.'}
        </p>
        {step > 0 && <Button type="button" variant="ghost" onClick={() => goTo(step - 1)}>Quay lại</Button>}
        <Button type="submit" disabled={submit.isPending}>
          {key === 'review' ? (submit.isPending ? 'Đang gửi…' : 'Gửi đơn đăng ký') : 'Tiếp tục'}
        </Button>
      </div>
    </form>
  );
}
