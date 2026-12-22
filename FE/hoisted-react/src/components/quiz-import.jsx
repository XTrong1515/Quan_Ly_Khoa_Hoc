import { useId, useRef, useState } from 'react';
import { AlertTriangle, Check, Download, FileUp, Info, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { importQuizFile, QuizImportError, QUIZ_IMPORT_ACCEPT, QUIZ_TEMPLATES } from '@/lib/quiz-import';
import { questionErrors, MAX_OPTIONS } from '@/lib/quiz-text';
import { askConfirm } from '@/lib/confirm';

const inputCls = 'field px-2.5 py-1.5 text-[13px]';
const QUIZ_MAX = 100; // khớp quizController.QUIZ_MAX_QUESTIONS

const EXAMPLE = `Câu 1: let khác var ở điểm nào?
A. Không khác gì
*B. let có phạm vi khối (block scope)
C. var không khai báo lại được

Câu 2: Những giá trị nào là falsy? (chọn nhiều đáp án)
A. 0
B. ""
C. "0"
Đáp án: A, B`;

/**
 * Nhập cả bộ câu hỏi từ file Word / Excel / CSV / văn bản: đọc trên trình duyệt → xem trước, sửa câu lỗi → lưu một lần.
 * `existing` = số câu quiz đang có (0 hoặc null khi chưa có quiz).
 */
export function QuizImportPanel({ apiBase, lesson, existing, onImported }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [notices, setNotices] = useState([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState('append');
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const ids = useId();
  const seq = useRef(0);

  const reset = () => { setItems([]); setNotices([]); setFileName(''); setError(null); setOnlyErrors(false); };

  const read = async (file) => {
    if (!file) return;
    setReading(true); setError(null);
    try {
      const result = await importQuizFile(file);
      setItems(result.questions.map((q) => ({ ...q, include: true, edited: false, key: (seq.current += 1) })));
      setNotices(result.notices);
      setFileName(file.name);
      setOnlyErrors(result.questions.some((q) => q.errors.length));
    } catch (err) {
      reset();
      setError(err instanceof QuizImportError ? err.message : 'Không đọc được file này. Hãy thử lưu lại theo file mẫu.');
      if (!(err instanceof QuizImportError)) console.error(err);
    } finally { setReading(false); }
  };

  const errorsOf = (q) => (q.edited ? questionErrors(q) : q.errors);
  const patch = (key, fn) => setItems((xs) => xs.map((x) => (x.key === key ? { ...fn(x), edited: true } : x)));
  const toggleCorrect = (key, oi) => patch(key, (q) => ({
    ...q,
    options: q.options.map((o, i) => (q.type === 'single' ? { ...o, isCorrect: i === oi } : i === oi ? { ...o, isCorrect: !o.isCorrect } : o)),
  }));
  const setType = (key, type) => patch(key, (q) => {
    if (type === 'multiple') return { ...q, type };
    const first = q.options.findIndex((o) => o.isCorrect);
    return { ...q, type, options: q.options.map((o, i) => ({ ...o, isCorrect: i === first })) };
  });

  const chosen = items.filter((q) => q.include);
  const broken = chosen.filter((q) => errorsOf(q).length);
  const replacing = existing > 0 && mode === 'replace';
  const total = (replacing ? 0 : existing ?? 0) + chosen.length;
  const shown = onlyErrors ? items.filter((q) => errorsOf(q).length) : items;

  const save = async () => {
    if (broken.length) { setOnlyErrors(true); return; }
    if (total > QUIZ_MAX) return;
    if (replacing && !(await askConfirm({
      title: 'Thay toàn bộ câu hỏi?', body: `${existing} câu đang có trong quiz sẽ bị xóa và thay bằng ${chosen.length} câu từ file.`, confirmLabel: 'Thay toàn bộ',
    }))) return;
    setSaving(true);
    try {
      const { data } = await api.post(`${apiBase}/lessons/${lesson.id}/quiz/import`, {
        mode: existing > 0 ? mode : 'append',
        questions: chosen.map((q) => ({ question: q.question.trim(), type: q.type, options: q.options.map((o) => ({ text: o.text.trim(), isCorrect: o.isCorrect })) })),
      });
      toast.success(`Đã nhập ${data.added} câu hỏi${data.created ? ' và tạo quiz cho bài học' : ''}`);
      reset(); setOpen(false);
      onImported?.();
    } catch (err) {
      const index = err.response?.data?.index;
      if (Number.isInteger(index) && chosen[index]) {
        const key = chosen[index].key;
        setItems((xs) => xs.map((x) => (x.key === key ? { ...x, edited: false, errors: [err.response.data.message] } : x)));
        setOnlyErrors(true);
      }
      setError(apiMessage(err, 'Chưa lưu được các câu hỏi. Danh sách vẫn còn ở đây — thử lại.'));
    } finally { setSaving(false); }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm border border-edge text-ink text-[13px] font-semibold hover:bg-accent/10 hover:text-accent transition-colors">
        <FileUp className="w-4 h-4" aria-hidden="true" /> Nhập câu hỏi từ file (Word, Excel)
      </button>
    );
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="border border-edge rounded-sm p-3 space-y-3 bg-bg-2">
      <div className="flex items-center gap-2">
        <FileUp className="w-4 h-4 text-accent" aria-hidden="true" />
        <h3 id={`${ids}-title`} className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] flex-1">Nhập câu hỏi từ file — xem trước rồi mới lưu</h3>
        <button type="button" onClick={async () => {
          if (items.length && !(await askConfirm({ title: 'Bỏ các câu hỏi vừa đọc?', body: `${items.length} câu đọc từ file chưa được lưu vào quiz.`, confirmLabel: 'Bỏ danh sách', cancelLabel: 'Xem tiếp' }))) return;
          reset(); setOpen(false);
        }}
          className="text-[12px] text-ink-3 hover:text-ink">Đóng</button>
      </div>

      {!items.length && (
        <>
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); read(e.dataTransfer.files[0]); }}
            className={cn('flex flex-wrap items-center gap-3 rounded-sm border border-dashed border-edge bg-bg p-4', over && 'border-accent bg-accent/5')}
          >
            <input ref={input} type="file" accept={QUIZ_IMPORT_ACCEPT} className="sr-only" aria-label="File câu hỏi"
              onChange={(e) => { read(e.target.files[0]); e.target.value = ''; }} />
            <p className="min-w-[200px] flex-1 text-[13px] text-ink-2">
              {reading ? 'Đang đọc file…' : 'Kéo file vào đây: Word (.docx), Excel (.xlsx), CSV hoặc .txt. File chỉ được đọc trên máy bạn.'}
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={() => input.current.click()} disabled={reading}>Chọn file</Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
            <span className="text-ink-3">Chưa có file theo mẫu?</span>
            {QUIZ_TEMPLATES.map((t) => (
              <a key={t.href} href={t.href} download className="inline-flex items-center gap-1 text-accent hover:underline">
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> {t.label}
              </a>
            ))}
          </div>
          <details className="text-[12px] text-ink-2">
            <summary className="cursor-pointer text-ink-3 hover:text-ink">Cách soạn câu hỏi trong Word / văn bản</summary>
            <pre className="mt-2 whitespace-pre-wrap rounded-sm bg-bg p-3 font-mono text-[12px] text-ink">{EXAMPLE}</pre>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Đáp án đúng: thêm dấu <code>*</code> trước chữ cái, <b>in đậm</b> / gạch chân đáp án, hoặc dòng <code>Đáp án: B</code>.</li>
              <li>Có bảng đáp án ở cuối đề (<code>1.B 2.C 3.A</code>) cũng được.</li>
              <li>Câu có từ 2 đáp án đúng trở lên tự thành câu nhiều đáp án.</li>
              <li>Excel: hàng đầu là tiêu đề <code>Câu hỏi | Loại | A | B | C | D | Đáp án đúng</code>, mỗi câu một hàng.</li>
            </ul>
          </details>
        </>
      )}

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-sm border border-danger/40 bg-danger/5 p-2.5 text-[13px] text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
        </p>
      )}

      {items.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <span className="font-medium text-ink">{fileName}</span>
            <span className="text-ink-3">{items.length} câu đọc được · {chosen.length} câu sẽ nhập</span>
            {broken.length > 0
              ? <span className="font-semibold text-danger">{broken.length} câu cần sửa</span>
              : <span className="inline-flex items-center gap-1 text-success-ink"><Check className="h-3.5 w-3.5" aria-hidden="true" /> Tất cả hợp lệ</span>}
            <label className="ml-auto inline-flex items-center gap-1.5 text-[12px] text-ink-2">
              <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} className="accent-[rgb(var(--accent))]" /> Chỉ hiện câu lỗi
            </label>
            <button type="button" onClick={reset} className="text-[12px] text-ink-3 hover:text-ink">Chọn file khác</button>
          </div>

          {notices.map((n) => (
            <p key={n} className="flex items-start gap-2 text-[12px] text-ink-3"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {n}</p>
          ))}

          <ol className="space-y-2">
            {shown.map((q) => {
              const n = items.indexOf(q) + 1;
              const errs = q.include ? errorsOf(q) : [];
              return (
                <li key={q.key} className={cn('rounded-sm border bg-bg p-3 space-y-2', errs.length ? 'border-danger/60' : 'border-edge', !q.include && 'opacity-50')}>
                  <div className="flex items-start gap-2">
                    <input type="checkbox" checked={q.include} onChange={(e) => setItems((xs) => xs.map((x) => (x.key === q.key ? { ...x, include: e.target.checked } : x)))}
                      aria-label={`Nhập câu ${n}`} className="mt-2 accent-[rgb(var(--accent))]" />
                    <span className="mt-1.5 font-mono text-[12px] text-ink-3">{n}.</span>
                    <textarea aria-label={`Nội dung câu ${n}`} value={q.question} rows={Math.min(6, q.question.split('\n').length + 1)}
                      onChange={(e) => patch(q.key, (x) => ({ ...x, question: e.target.value }))} className={cn(inputCls, 'resize-y')} />
                    <select aria-label={`Loại câu ${n}`} value={q.type} onChange={(e) => setType(q.key, e.target.value)} className={cn(inputCls, 'w-auto shrink-0')}>
                      <option value="single">1 đáp án</option>
                      <option value="multiple">Nhiều đáp án</option>
                    </select>
                  </div>
                  <div className="grid gap-1.5 pl-10 sm:grid-cols-2">
                    {q.options.map((o, oi) => (
                      <div key={oi} className="flex items-center gap-1.5">
                        <button type="button" onClick={() => toggleCorrect(q.key, oi)} aria-pressed={o.isCorrect} aria-label={`Câu ${n}, đánh dấu đáp án ${oi + 1} là đúng`}
                          className={cn('grid h-5 w-5 shrink-0 place-items-center rounded border', o.isCorrect ? 'border-success bg-success text-bg' : 'border-edge text-transparent')}>
                          <Check className="h-3 w-3" />
                        </button>
                        <input aria-label={`Câu ${n}, đáp án ${oi + 1}`} value={o.text} className={inputCls}
                          onChange={(e) => patch(q.key, (x) => ({ ...x, options: x.options.map((y, i) => (i === oi ? { ...y, text: e.target.value } : y)) }))} />
                        <button type="button" onClick={() => patch(q.key, (x) => ({ ...x, options: x.options.filter((_, i) => i !== oi) }))}
                          aria-label={`Câu ${n}, xóa đáp án ${oi + 1}`} className="p-1 text-ink-3 hover:text-danger"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                    {q.options.length < MAX_OPTIONS && (
                      <button type="button" onClick={() => patch(q.key, (x) => ({ ...x, options: [...x.options, { text: '', isCorrect: false }] }))}
                        className="inline-flex items-center gap-1 justify-self-start text-[12px] text-ink-3 hover:text-accent">
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Thêm đáp án
                      </button>
                    )}
                  </div>
                  {errs.length > 0 && (
                    <p className="pl-10 text-[12px] text-danger">
                      {errs.join(' · ')}{q.line ? <span className="text-ink-3"> (dòng {q.line} trong file)</span> : null}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          {onlyErrors && !shown.length && <p className="text-[13px] text-ink-3">Không còn câu lỗi.</p>}

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            {existing > 0 && (
              <fieldset className="flex flex-wrap items-center gap-3 text-[13px] text-ink-2">
                <legend className="sr-only">Cách nhập</legend>
                <label className="inline-flex items-center gap-1.5"><input type="radio" name={`${ids}-mode`} checked={mode === 'append'} onChange={() => setMode('append')} /> Thêm vào sau {existing} câu đang có</label>
                <label className="inline-flex items-center gap-1.5"><input type="radio" name={`${ids}-mode`} checked={mode === 'replace'} onChange={() => setMode('replace')} /> Thay toàn bộ</label>
              </fieldset>
            )}
            {total > QUIZ_MAX && <span className="text-[12px] text-danger">Một quiz tối đa {QUIZ_MAX} câu (sẽ thành {total} câu).</span>}
            <Button size="sm" className="ml-auto" onClick={save} disabled={saving || !chosen.length || total > QUIZ_MAX}>
              {saving ? 'Đang lưu…' : broken.length ? `Còn ${broken.length} câu cần sửa` : `Lưu ${chosen.length} câu vào quiz`}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

