import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Plus, Trash2, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ExerciseResults } from './exercise-results.jsx';
import { askConfirm, askDiscard } from '@/lib/confirm';

const CodeEditor = lazy(() => import('./code-editor.jsx'));

const inputCls = 'field';
const labelCls = 'field-label';

const EMPTY = {
  title: '', functionName: 'solve', timeLimitMs: 1000, language: 'javascript', compareMode: 'exact', hints: [],
  descriptionMd: '## Đề bài\n\nViết hàm `solve(...)` …\n\n## Ví dụ\n\n',
  starterCode: 'function solve() {\n  // Viết code của bạn ở đây\n}\n',
  solutionCode: '',
  tests: [{ input: '[]', expected: 'null', hidden: false, name: '' }],
};

const COMPARE_OPTIONS = [
  ['exact', 'Chính xác', 'Kết quả phải bằng đúng expected (mặc định)'],
  ['float', 'Số thực (sai số 1e-6)', 'Cho phép lệch nhỏ khi làm tròn số thực: 0.1 + 0.2 vẫn bằng 0.3'],
  ['unordered', 'Mảng không cần thứ tự', 'Đề "trả về theo thứ tự bất kỳ": [2, 1] cũng đúng khi expected là [1, 2]'],
];
const MAX_HINTS = 5;

/** Soạn bài tập lập trình cho 1 bài học (admin / giảng viên — cùng API qua apiBase). */
export function ExerciseEditorModal({ apiBase, lesson, onClose }) {
  const qc = useQueryClient();
  const queryKey = ['author-exercise', apiBase, lesson.id];
  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: () => api.get(`${apiBase}/lessons/${lesson.id}/exercise`).then((r) => r.data),
  });

  const [form, setForm]         = useState(null);
  const [check, setCheck]       = useState(null);
  const [busy, setBusy]         = useState(false);

  useEffect(() => {
    if (isLoading || form) return;
    setForm(data?.exercise
      ? { ...data.exercise, compareMode: data.exercise.compareMode ?? 'exact', hints: data.exercise.hints ?? [] }
      : { ...EMPTY, title: lesson.title });
  }, [data, isLoading, form, lesson.title]);

  const [dirty, setDirty]       = useState(false);
  const set = (key) => (value) => { setDirty(true); setForm((f) => ({ ...f, [key]: value })); };
  const setTest = (i, key, value) => { setDirty(true); setForm((f) => ({ ...f, tests: f.tests.map((t, idx) => (idx === i ? { ...t, [key]: value } : t)) })); };

  const payload = () => ({
    title: form.title, functionName: form.functionName, timeLimitMs: Number(form.timeLimitMs), language: form.language ?? 'javascript',
    compareMode: form.compareMode ?? 'exact', hints: (form.hints ?? []).map((h) => h.trim()).filter(Boolean),
    descriptionMd: form.descriptionMd, starterCode: form.starterCode, solutionCode: form.solutionCode,
    testCases: form.tests.map((t) => ({ input: t.input, expected: t.expected, hidden: !!t.hidden, name: t.name ?? '' })),
  });

  const validate = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.post(`${apiBase}/lessons/${lesson.id}/exercise/validate`, payload());
      setCheck(res);
      if (res.status === 'ACCEPTED') toast.success('Lời giải qua mọi test — đề hợp lệ');
    } catch (err) { toast.error(apiMessage(err, 'Chưa kiểm tra được lời giải. Thử lại sau giây lát.')); }
    finally { setBusy(false); }
  };

  const save = async () => {
    setBusy(true);
    try {
      await api.put(`${apiBase}/lessons/${lesson.id}/exercise`, payload());
      toast.success('Đã lưu bài tập');
      qc.invalidateQueries({ queryKey });
      onClose();
    } catch (err) {
      // 422: lời giải mẫu không qua đề → hiện kết quả từng test để sửa đúng chỗ
      if (err?.response?.data?.result) setCheck(err.response.data.result);
      toast.error(apiMessage(err, 'Chưa lưu được bài tập. Nội dung vẫn còn trong form — thử lại.'));
    }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!(await askConfirm({ title: 'Xóa bài tập này?', body: 'Lịch sử nộp bài của học viên cũng bị xóa.', confirmLabel: 'Xóa bài tập' }))) return;
    try {
      await api.delete(`${apiBase}/lessons/${lesson.id}/exercise`);
      toast.success('Đã xóa bài tập');
      qc.invalidateQueries({ queryKey });
      onClose();
    } catch (err) { toast.error(apiMessage(err, 'Chưa xóa được bài tập. Thử lại sau giây lát.')); }
  };

  return (
    <Dialog onClose={onClose} dismiss="none" onCancel={confirmDiscard(dirty)} aria-labelledby="exercise-editor-title"
      className="max-w-4xl max-h-[92dvh] overflow-hidden open:flex open:flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line shrink-0">
          <div>
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-0.5">Bài tập lập trình</p>
            <h2 id="exercise-editor-title" className="font-semibold text-[14px] text-ink truncate max-w-[560px]">{lesson.title}</h2>
          </div>
          <button type="button" onClick={async () => { if (!dirty || await askDiscard()) onClose(); }}
            aria-label="Đóng" className="p-1.5 rounded hover:bg-bg-2 text-ink-3"><X className="w-4 h-4" /></button>
        </div>

        {!form ? (
          <p className="p-6 font-mono text-[12px] text-ink-3">Đang tải…</p>
        ) : (
          <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
            <div className="grid sm:grid-cols-[1fr_180px_140px_120px] gap-3">
              <div><label htmlFor="exercise-title" className={labelCls}>Tiêu đề *</label>
                <input id="exercise-title" value={form.title} onChange={(e) => set('title')(e.target.value)} className={inputCls} /></div>
              <div><label htmlFor="exercise-fn" className={labelCls}>Tên hàm học viên viết *</label>
                <input id="exercise-fn" value={form.functionName} onChange={(e) => set('functionName')(e.target.value)} className={cn(inputCls, 'font-mono')} placeholder="sum" /></div>
              <div><label className={labelCls} htmlFor="ex-language">Ngôn ngữ</label>
                <select id="ex-language" value={form.language ?? 'javascript'} onChange={(e) => set('language')(e.target.value)} className={inputCls}
                  title="TypeScript: code được kiểm tra kiểu (strict) trước khi chạy test">
                  <option value="javascript">JavaScript</option>
                  <option value="typescript">TypeScript</option>
                </select></div>
              <div><label htmlFor="exercise-limit" className={labelCls}>Giới hạn (ms)</label>
                <input id="exercise-limit" type="number" min="100" max="5000" value={form.timeLimitMs} onChange={(e) => set('timeLimitMs')(e.target.value)} className={inputCls} /></div>
            </div>

            <div className="grid sm:grid-cols-[220px_1fr] gap-3 items-start">
              <div><label htmlFor="exercise-compare" className={labelCls}>Cách so kết quả</label>
                <select id="exercise-compare" value={form.compareMode ?? 'exact'} onChange={(e) => set('compareMode')(e.target.value)} className={inputCls}>
                  {COMPARE_OPTIONS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                </select></div>
              <p className="text-[12px] text-ink-3 sm:pt-6">{COMPARE_OPTIONS.find(([v]) => v === (form.compareMode ?? 'exact'))?.[2]}</p>
            </div>

            <div><label htmlFor="exercise-desc" className={labelCls}>Đề bài (Markdown) *</label>
              <textarea id="exercise-desc" value={form.descriptionMd} onChange={(e) => set('descriptionMd')(e.target.value)} rows={6}
                className={cn(inputCls, 'font-mono text-[13px] resize-y')} /></div>

            <Suspense fallback={<p className="font-mono text-[12px] text-ink-3">Đang tải editor…</p>}>
              <div className="grid lg:grid-cols-2 gap-3">
                <div>
                  <p className={labelCls} aria-hidden="true">Code mẫu cho học viên</p>
                  <div className="border border-edge rounded-lg overflow-hidden"><CodeEditor ariaLabel="Code mẫu cho học viên" value={form.starterCode} onChange={set('starterCode')} height="160px" language={form.language} /></div>
                </div>
                <div>
                  <p className={labelCls} aria-hidden="true">Lời giải mẫu (kiểm tra đề · mở cho học viên sau khi họ giải đúng)</p>
                  <div className="border border-edge rounded-lg overflow-hidden"><CodeEditor ariaLabel="Lời giải (ẩn — dùng để kiểm tra đề)" value={form.solutionCode} onChange={set('solutionCode')} height="160px" language={form.language} /></div>
                </div>
              </div>
            </Suspense>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <p className={labelCls}>Test case — input là mảng tham số JSON, expected là JSON, tên trường hợp hiện cho học viên cả khi test ẩn</p>
                <button type="button" onClick={() => set('tests')([...form.tests, { input: '[]', expected: 'null', hidden: true, name: '' }])}
                  className="flex items-center gap-1 font-mono text-[11px] text-accent hover:underline"><Plus className="w-3 h-3" /> Thêm test</button>
              </div>
              <div className="space-y-2">
                {form.tests.map((t, i) => (
                  <div key={i} className="grid grid-cols-[28px_1fr_1fr_1fr_auto_auto] gap-2 items-center">
                    <span className="font-mono text-[11px] text-ink-3 text-right">#{i + 1}</span>
                    <input aria-label={`Test ${i + 1}: input (mảng tham số JSON)`} value={t.input} onChange={(e) => setTest(i, 'input', e.target.value)} className={cn(inputCls, 'font-mono text-[12px]')} placeholder="[1, 2]" />
                    <input aria-label={`Test ${i + 1}: expected (JSON)`} value={t.expected} onChange={(e) => setTest(i, 'expected', e.target.value)} className={cn(inputCls, 'font-mono text-[12px]')} placeholder="3" />
                    <input aria-label={`Test ${i + 1}: tên trường hợp (vd mảng rỗng)`} value={t.name ?? ''} maxLength={100} onChange={(e) => setTest(i, 'name', e.target.value)} className={cn(inputCls, 'text-[12px]')} placeholder="Tên: mảng rỗng, số âm…" />
                    <label className="flex items-center gap-1 text-[12px] text-ink-2 cursor-pointer whitespace-nowrap">
                      <input type="checkbox" checked={!!t.hidden} onChange={(e) => setTest(i, 'hidden', e.target.checked)} className="accent-accent" /> Ẩn
                    </label>
                    <button type="button" disabled={form.tests.length === 1}
                      onClick={() => set('tests')(form.tests.filter((_, idx) => idx !== i))}
                      className="p-1 rounded text-ink-3 hover:text-danger hover:bg-danger/10 disabled:opacity-30"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <p className={labelCls}>Gợi ý theo bậc (không bắt buộc) — học viên mở lần lượt, gợi ý sau cụ thể hơn gợi ý trước</p>
                {(form.hints?.length ?? 0) < MAX_HINTS && (
                  <button type="button" onClick={() => set('hints')([...(form.hints ?? []), ''])}
                    className="flex items-center gap-1 font-mono text-[11px] text-accent hover:underline"><Plus className="w-3 h-3" /> Thêm gợi ý</button>
                )}
              </div>
              <div className="space-y-2">
                {(form.hints ?? []).map((h, i) => (
                  <div key={i} className="grid grid-cols-[28px_1fr_auto] gap-2 items-start">
                    <span className="font-mono text-[11px] text-ink-3 text-right pt-2">{i + 1}</span>
                    <textarea aria-label={`Gợi ý ${i + 1}`} value={h} maxLength={500} rows={2}
                      onChange={(e) => set('hints')(form.hints.map((x, j) => (j === i ? e.target.value : x)))}
                      className={cn(inputCls, 'text-[13px] resize-y')} placeholder={i === 0 ? 'Vd: Nghĩ xem cần duyệt mảng mấy lần?' : 'Gợi ý cụ thể hơn…'} />
                    <button type="button" aria-label={`Xóa gợi ý ${i + 1}`} onClick={() => set('hints')(form.hints.filter((_, j) => j !== i))}
                      className="p-1 mt-1.5 rounded text-ink-3 hover:text-danger hover:bg-danger/10"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                {!form.hints?.length && <p className="text-[12px] text-ink-3">Chưa có gợi ý. Học viên vẫn có "AI nhận xét" — gợi ý của bạn dùng được cả khi AI không khả dụng.</p>}
              </div>
            </div>

            {check && <ExerciseResults result={check} title="Kiểm tra lời giải" />}
          </div>
        )}

        {form && (
          <div className="flex items-center gap-2 px-5 py-3 border-t border-line shrink-0">
            {data?.exercise && (
              <button onClick={remove} className="px-3 py-1.5 rounded-lg text-[12px] text-ink-3 hover:text-danger hover:bg-danger/10">Xóa bài tập</button>
            )}
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={validate} disabled={busy || !form.solutionCode.trim()}
                title={form.solutionCode.trim() ? 'Chạy lời giải qua toàn bộ test' : 'Cần nhập lời giải'}>
                <FlaskConical className="w-3.5 h-3.5" /> Kiểm tra đề
              </Button>
              <Button size="sm" onClick={save} disabled={busy}>{busy ? 'Đang xử lý…' : 'Lưu bài tập'}</Button>
            </div>
          </div>
        )}
    </Dialog>
  );
}
