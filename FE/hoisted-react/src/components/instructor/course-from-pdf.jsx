import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp, FileText, Info, Loader2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { LessonProse } from '@/components/lesson/lesson-prose.jsx';
import { AI_GENERATE_TIMEOUT_MS } from '@/components/ai/assistants.js';
import { api, apiMessage } from '@/lib/api';
import { levelLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

const API = '/api/instructor';
const MAX_MB = 20;
const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
const EXTRA_SECTION = 'Phần bổ sung'; // phần ban đầu bị bỏ mà giảng viên chọn lại

/** Khớp coursePdfController.readingMinutes. */
const readingMinutes = (content) => Math.max(1, Math.round(content.split(/\s+/).length / 180));

const fileProblem = (file) => {
  if (!/\.pdf$/i.test(file.name)) return 'Chỉ nhận file PDF. Nếu là Word hoặc PowerPoint, hãy xuất sang PDF trước.';
  if (file.size > MAX_MB * 1024 * 1024) return `File nặng ${(file.size / 1024 / 1024).toFixed(1)} MB, tối đa ${MAX_MB} MB.`;
  return null;
};

/** Bản nháp từ server → dữ liệu form: mỗi chương / bài có key và cờ "đưa vào khóa". */
function toForm(draft) {
  let key = 0;
  const lesson = (l, include) => ({ ...l, key: (key += 1), include });
  return {
    title: draft.title, shortDescription: draft.shortDescription, description: draft.description, level: draft.level, price: 0, categoryId: '',
    sections: draft.sections.map((s) => ({ key: (key += 1), title: s.title, lessons: s.lessons.map((l) => lesson(l, true)) })),
    skipped: draft.skipped.map((l) => lesson(l, false)),
  };
}

function PickFile({ onPick, error }) {
  const id = useId();
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const take = (file) => { if (file) onPick(file); };
  return (
    <div className="p-5">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
        className={cn('flex flex-col items-center gap-3 rounded border border-dashed border-edge px-4 py-10 text-center transition-colors focus-within:border-accent',
          over && 'border-accent bg-accent/5', error && 'border-danger')}>
        <FileText className="h-6 w-6 text-accent" aria-hidden="true" />
        <p className="text-[14px] text-ink">Kéo file PDF vào đây, hoặc chọn từ máy</p>
        {/* Đặt lại value để chọn lại cùng một file vẫn có sự kiện change */}
        <input ref={input} id={id} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="File PDF" aria-describedby={`${id}-note`}
          onChange={(e) => { take(e.target.files[0]); e.target.value = ''; }} />
        <Button type="button" onClick={() => input.current.click()}><Upload className="h-4 w-4" aria-hidden="true" /> Chọn file PDF</Button>
        <p id={`${id}-note`} className="text-[12px] text-ink-3">Tối đa {MAX_MB} MB, 400 trang. Cần PDF có chữ, bản scan không đọc được.</p>
      </div>
      {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
      <ul className="mt-4 space-y-1.5 text-[13px] leading-relaxed text-ink-2">
        <li>AI đặt tên bài, viết mô tả và chia chương nếu tài liệu chưa có chương. Nội dung bài lấy nguyên từ file.</li>
        <li>Bạn xem và sửa trước, sau đó mới tạo khóa học ở trạng thái Nháp.</li>
        <li>Ảnh trong file không được nhập. File chỉ dùng để đọc, không lưu lại.</li>
      </ul>
    </div>
  );
}

function Reading({ fileName, onCancel }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" />
      <p role="status" className="text-[14px] font-medium text-ink">Đang đọc “{fileName}” và chia bài</p>
      <p className="text-[13px] text-ink-3">
        {seconds < 75 ? 'Thường mất khoảng 1 phút.' : 'AI đang bận nên lâu hơn bình thường, tối đa khoảng 2 phút.'} <span className="tabular-nums">{seconds}s</span>
      </p>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Hủy</Button>
    </div>
  );
}

function LessonRow({ lesson, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-line last:border-0">
      <div className="flex items-center gap-2.5 px-3 py-2">
        <input type="checkbox" checked={lesson.include} onChange={(e) => onChange({ include: e.target.checked })}
          aria-label={`Đưa bài "${lesson.title}" vào khóa học`} className="h-4 w-4 shrink-0 accent-[rgb(var(--accent))]" />
        <input value={lesson.title} onChange={(e) => onChange({ title: e.target.value })} maxLength={255} disabled={!lesson.include} aria-label="Tên bài học"
          className={cn('field min-w-0 flex-1 py-1.5', lesson.include && !lesson.title.trim() && 'border-danger')} />
        <span className="hidden shrink-0 text-[12px] tabular-nums text-ink-3 sm:block">{readingMinutes(lesson.content)} phút đọc</span>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] text-ink-2 hover:bg-bg-2 hover:text-ink">
          Nội dung {open ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
        </button>
      </div>
      {open && <div className="max-h-96 overflow-y-auto border-t border-line bg-bg px-5 py-4"><LessonProse content={lesson.content} /></div>}
    </li>
  );
}

function Review({ draft, form, setForm, onCreated, onRestart }) {
  const ids = useId();
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const bind = (name) => ({ id: `${ids}-${name}`, value: form[name], onChange: (e) => set({ [name]: e.target.value }) });
  const patchSection = (key, patch) => set({ sections: form.sections.map((s) => (s.key === key ? { ...s, ...patch } : s)) });
  const patchLesson = (list, key, patch) => list.map((l) => (l.key === key ? { ...l, ...patch } : l));

  const { data } = useQuery({
    queryKey: ['instructor-categories'],
    queryFn: () => api.get(`${API}/categories`).then((r) => r.data),
    staleTime: 300_000,
  });

  const picked = (lessons) => lessons.filter((l) => l.include).map(({ title, content }) => ({ title, content }));
  const sections = [
    ...form.sections.map((s) => ({ title: s.title, lessons: picked(s.lessons) })),
    { title: EXTRA_SECTION, lessons: picked(form.skipped) },
  ].filter((s) => s.lessons.length);
  const lessons = sections.flatMap((s) => s.lessons);
  const problem = (!form.title.trim() && 'Nhập tên khóa học')
    || (!form.categoryId && 'Chọn danh mục cho khóa học')
    || (!lessons.length && 'Chọn ít nhất 1 bài học')
    || (sections.some((s) => !s.title.trim()) && 'Có chương chưa có tên')
    || (lessons.some((l) => !l.title.trim()) && 'Có bài học chưa có tên') || null;

  const [tried, setTried] = useState(false);
  const create = useMutation({
    mutationFn: () => api.post(`${API}/courses/import`, {
      title: form.title, shortDescription: form.shortDescription, description: form.description,
      level: form.level, price: Number(form.price) || 0, categoryId: Number(form.categoryId), sections,
    }, { timeout: 60_000 }).then((r) => r.data),
    onSuccess: onCreated,
  });

  // Báo ngay cạnh nút: toast nằm dưới lớp mờ của <dialog> nên không đọc được
  const message = (tried && problem)
    || (create.isError && apiMessage(create.error, 'Chưa tạo được khóa học. Bản nháp vẫn còn đây, thử lại sau giây lát.')) || null;

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); setTried(true); if (!problem && !create.isPending) create.mutate(); }}
      // Enter khi đang sửa tên bài không được tạo luôn khóa học
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); }}>
      <div className="space-y-6 p-5">
        {draft.notice && (
          <p className="flex items-start gap-2 rounded border border-warn/40 bg-warn/10 px-3 py-2.5 text-[13px] text-ink">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" /> {draft.notice}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <label htmlFor={`${ids}-title`} className="field-label">Tên khóa học</label>
            <input {...bind('title')} maxLength={255} className="field" />
          </div>
          <div>
            <label htmlFor={`${ids}-categoryId`} className="field-label">Danh mục</label>
            <select {...bind('categoryId')} className="field">
              <option value="">Chọn danh mục</option>
              {(data?.categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${ids}-level`} className="field-label">Cấp độ</label>
            <select {...bind('level')} className="field">{LEVELS.map((l) => <option key={l} value={l}>{levelLabel(l)}</option>)}</select>
          </div>
          <div>
            <label htmlFor={`${ids}-price`} className="field-label">Giá (đ, 0 = miễn phí)</label>
            <input {...bind('price')} type="number" min={0} step={1000} className="field" />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor={`${ids}-shortDescription`} className="field-label">Mô tả ngắn</label>
            <input {...bind('shortDescription')} maxLength={500} className="field" />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor={`${ids}-description`} className="field-label">Mô tả chi tiết (Markdown)</label>
            <textarea {...bind('description')} rows={6} maxLength={20000} className="field resize-y" />
          </div>
        </div>

        <section aria-labelledby={`${ids}-lessons`}>
          <h3 id={`${ids}-lessons`} className="mb-1 text-[15px] font-semibold text-ink">Chương và bài học</h3>
          <p className="mb-3 text-[13px] text-ink-3">Bỏ chọn bài không cần. Nội dung, quiz và video của từng bài sửa được sau khi tạo khóa.</p>
          <div className="space-y-4">
            {form.sections.map((s, i) => (
              <div key={s.key} className="overflow-hidden rounded border border-edge">
                <div className="flex items-center gap-2.5 border-b border-line bg-bg-2 px-3 py-2">
                  <span className="shrink-0 text-[12px] text-ink-3">Chương {i + 1}</span>
                  <input value={s.title} onChange={(e) => patchSection(s.key, { title: e.target.value })} maxLength={255} aria-label={`Tên chương ${i + 1}`}
                    className={cn('field min-w-0 flex-1 py-1.5 font-semibold', !s.title.trim() && 'border-danger')} />
                </div>
                <ul>
                  {s.lessons.map((l) => (
                    <LessonRow key={l.key} lesson={l} onChange={(patch) => patchSection(s.key, { lessons: patchLesson(s.lessons, l.key, patch) })} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {form.skipped.length > 0 && (
          <section aria-labelledby={`${ids}-skipped`}>
            <h3 id={`${ids}-skipped`} className="mb-1 text-[15px] font-semibold text-ink">Phần không đưa vào khóa</h3>
            <p className="mb-3 text-[13px] text-ink-3">Thường là bìa, mục lục, lời kết. Phần nào bạn chọn lại sẽ nằm trong chương “{EXTRA_SECTION}” ở cuối.</p>
            <ul className="overflow-hidden rounded border border-edge">
              {form.skipped.map((l) => (
                <LessonRow key={l.key} lesson={l} onChange={(patch) => set({ skipped: patchLesson(form.skipped, l.key, patch) })} />
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-bg-1 px-5 py-3.5">
        <div className="mr-auto text-[13px]">
          <p className="tabular-nums text-ink-2">{sections.length} chương, {lessons.length} bài học từ {draft.pages} trang</p>
          {message && <p role="alert" className="text-danger">{message}</p>}
        </div>
        <Button type="button" variant="ghost" onClick={onRestart} disabled={create.isPending}>Chọn file khác</Button>
        <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Đang tạo…' : 'Tạo khóa nháp'}</Button>
      </div>
    </form>
  );
}

/** Tạo khóa học từ file PDF: chọn file → AI chia bài → giảng viên duyệt → khóa Nháp. Dùng ở trang khóa học và khung chat trợ lý. */
export function CourseFromPdfDialog({ onClose }) {
  const ids = useId();
  const navigate = useNavigate();
  const abort = useRef(null);
  const [file, setFile] = useState(null);   // đang đọc
  const [draft, setDraft] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => () => abort.current?.abort(), []);

  const read = async (picked) => {
    const problem = fileProblem(picked);
    setError(problem);
    if (problem) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setFile(picked);
    try {
      const body = new FormData();
      body.append('pdf', picked);
      const { data } = await api.post(`${API}/ai/course-draft`, body, { timeout: AI_GENERATE_TIMEOUT_MS, signal: ctl.signal });
      setForm(toForm(data));
      setDraft(data);
    } catch (err) {
      if (!ctl.signal.aborted) setError(apiMessage(err, 'Chưa đọc được file. Thử lại sau giây lát.'));
    } finally {
      if (abort.current === ctl) setFile(null);
    }
  };

  const confirmLoss = () => !draft || window.confirm('Bỏ bản nháp này? Các chỉnh sửa của bạn sẽ mất và phải đọc lại file.');
  const created = ({ id, lessons }) => {
    toast.success(`Đã tạo khóa nháp với ${lessons} bài học. Xem lại nội dung, thêm quiz hoặc video rồi gửi duyệt.`);
    onClose();
    navigate(`/instructor/courses?open=${id}`);
  };

  return (
    <Dialog onClose={onClose} dismiss={draft || file ? 'none' : 'closerequest'} onCancel={confirmDiscard(Boolean(draft))} aria-labelledby={`${ids}-title`}
      className={draft ? 'max-w-[920px]' : 'max-w-[560px]'}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line bg-bg-1 px-5 py-4">
        <h2 id={`${ids}-title`} className="font-display text-[18px] font-semibold text-ink">{draft ? 'Xem lại khóa học từ PDF' : 'Tạo khóa học từ PDF'}</h2>
        <button type="button" onClick={() => { if (confirmLoss()) onClose(); }} aria-label="Đóng"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-bg-2 hover:text-ink">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {draft
        ? <Review draft={draft} form={form} setForm={setForm} onCreated={created} onRestart={() => { if (confirmLoss()) { setDraft(null); setForm(null); } }} />
        : file
          ? <Reading fileName={file.name} onCancel={() => abort.current?.abort()} />
          : <PickFile onPick={read} error={error} />}
    </Dialog>
  );
}
