import { useEffect, useId, useRef, useState } from 'react';
import { FileUp, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { LessonProse } from '@/components/lesson/lesson-prose.jsx';
import { api, apiMessage } from '@/lib/api';
import { IMPORT_ACCEPT, ImportError, importLessonFile } from '@/lib/import-lesson-file';
import { cn } from '@/lib/utils';
import { AI_GENERATE_TIMEOUT_MS } from './assistants.js';

const inputCls = 'field text-[13px]';
const LENGTHS = [['short', 'Ngắn (~400 từ)'], ['medium', 'Vừa (~750 từ)'], ['long', 'Dài (~1.200 từ)']];

/** Nội dung chờ duyệt (AI soạn hoặc nhập từ file): xem trước rồi chọn bỏ / chèn / thay thế. */
function DraftReview({ content, hasValue, useLabel, onDiscard, onApply }) {
  return (
    <div className="rounded-lg border border-edge bg-bg">
      <div className="max-h-80 overflow-y-auto p-4"><LessonProse content={content} /></div>
      <div className="flex justify-end gap-2 px-3 py-2 border-t border-line">
        <Button size="sm" variant="ghost" type="button" onClick={onDiscard}>Bỏ</Button>
        {hasValue && <Button size="sm" variant="ghost" type="button" onClick={() => onApply('append')}>Chèn vào cuối</Button>}
        <Button size="sm" type="button" onClick={() => onApply('replace')}>{hasValue ? 'Thay thế nội dung' : useLabel}</Button>
      </div>
    </div>
  );
}

/**
 * Soạn nội dung bài học (Markdown) + nhập từ file .docx / .md + AI soạn bản nháp.
 * Không có gì tự lưu: nội dung nhập / bản nháp chỉ vào ô soạn, giảng viên bấm "Lưu" của form mới lưu.
 * Ô soạn đang có nội dung thì luôn hỏi thay thế hay chèn, không ghi đè.
 */
export function LessonContentEditor({ apiBase, lesson, value, onChange, title = '', onTitleChange }) {
  const labelId = useId();
  const [tab, setTab]           = useState('edit');
  const [aiOpen, setAiOpen]     = useState(false);
  const [outline, setOutline]   = useState('');
  const [length, setLength]     = useState('medium');
  const [rewrite, setRewrite]   = useState(false);
  const [draft, setDraft]       = useState(null);
  const [loading, setLoading]   = useState(false);
  const [imported, setImported] = useState(null); // { fileName, markdown } chờ chọn thay thế / chèn
  const [reading, setReading]   = useState(false);
  const fileRef = useRef(null);
  // Giảng viên vẫn gõ được trong lúc đọc file → so với giá trị mới nhất, không phải lúc bấm nút
  const latest = useRef({ value, title });
  useEffect(() => { latest.current = { value, title }; }, [value, title]);

  const generate = async () => {
    setLoading(true);
    try {
      const { data } = await api.post(`${apiBase}/lessons/${lesson.id}/ai/content`, { outline, length, rewrite }, { timeout: AI_GENERATE_TIMEOUT_MS });
      setDraft(data.markdown);
      toast.success('AI đã soạn bản nháp — xem lại trước khi dùng');
    } catch (err) {
      toast.error(apiMessage(err, 'AI chưa soạn được nội dung'));
    } finally { setLoading(false); }
  };

  const put = (mode, text) => onChange(mode === 'append' && value.trim() ? `${value.trim()}\n\n${text}` : text);

  const importFile = async (file) => {
    setReading(true);
    setImported(null);
    try {
      const result = await importLessonFile(file);
      const now = latest.current;
      // Tiêu đề đầu file là tên bài → điền vào ô tên nếu còn trống, và không lặp lại trong nội dung
      const fillTitle = !!result.title && !now.title.trim() && !!onTitleChange;
      const sameTitle = !!result.title && result.title.toLowerCase() === now.title.trim().toLowerCase();
      const markdown = fillTitle || sameTitle ? result.body : result.markdown;
      if (fillTitle) onTitleChange(result.title);
      if (now.value.trim()) {
        setImported({ fileName: file.name, markdown });
      } else {
        onChange(markdown);
        setTab('preview');
        toast.success('Đã nhập nội dung từ file. Xem lại rồi bấm "Lưu" để lưu bài học');
      }
      result.notices.forEach((text) => toast.warning(text, { duration: 10000 }));
    } catch (err) {
      toast.error(err instanceof ImportError ? err.message : 'Chưa nhập được file này. Thử lại sau giây lát.');
    } finally { setReading(false); }
  };

  const applyImported = (mode) => {
    put(mode, imported.markdown);
    setImported(null);
    setTab('preview');
    toast.message('Đã đưa nội dung từ file vào bài. Bấm "Lưu" để lưu bài học');
  };

  const apply = (mode) => {
    put(mode, draft);
    setDraft(null);
    setAiOpen(false);
    setTab('preview');
    toast.message('Đã đưa bản nháp vào nội dung — bấm "Lưu" để lưu bài học');
  };

  return (
    <div className="mt-3 pt-3 border-t border-line">
      <div className="flex flex-wrap items-center gap-1 mb-2">
        <p id={labelId} className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mr-2">Nội dung bài học (Markdown)</p>
        {[['edit', 'Soạn'], ['preview', 'Xem trước']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={cn('px-2 py-0.5 rounded text-[11px]', tab === k ? 'bg-accent text-accent-ink ring-1 ring-inset ring-accent/30' : 'text-ink-3 hover:text-ink')}>
            {l}
          </button>
        ))}
        <input ref={fileRef} type="file" accept={IMPORT_ACCEPT} className="hidden" aria-label="Chọn file nội dung bài học"
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) importFile(file); }} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={reading}
          title="Chuyển file Word (.docx) hoặc Markdown (.md) thành nội dung bài học"
          className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-accent hover:bg-accent/10 disabled:opacity-60">
          <FileUp className="w-3 h-3" /> {reading ? 'Đang đọc file…' : 'Nhập từ Word / Markdown'}
        </button>
        {lesson && (
          <button type="button" onClick={() => setAiOpen((v) => !v)}
            className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-accent hover:bg-accent/10">
            <Sparkles className="w-3 h-3" /> AI soạn nội dung
          </button>
        )}
      </div>

      {imported && (
        <div className="mb-3 p-3 rounded-sm border border-edge bg-bg-2 space-y-2">
          <p className="text-[12px] text-ink-2">
            Nội dung từ <b className="text-ink break-all">{imported.fileName}</b>. Bài đang có nội dung, bạn muốn thay thế hay chèn vào cuối?
          </p>
          <DraftReview content={imported.markdown} hasValue={!!value.trim()} useLabel="Dùng nội dung này"
            onDiscard={() => setImported(null)} onApply={applyImported} />
        </div>
      )}

      {aiOpen && (
        <div className="mb-3 p-3 rounded-sm border border-edge bg-bg-2 space-y-2">
          <textarea aria-label="Dàn ý cho AI soạn bài (tùy chọn)" value={outline} onChange={(e) => setOutline(e.target.value.slice(0, 2000))} rows={3}
            placeholder="Dàn ý / ý chính muốn có (tùy chọn) — vd: var vs let/const, TDZ, ví dụ thực tế với vòng lặp"
            className={cn(inputCls, 'resize-y')} />
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Độ dài bài AI soạn" value={length} onChange={(e) => setLength(e.target.value)} className={cn(inputCls, 'w-auto')}>
              {LENGTHS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-[12px] text-ink-2 cursor-pointer">
              <input type="checkbox" checked={rewrite} onChange={(e) => setRewrite(e.target.checked)} className="accent-accent" />
              Viết lại dựa trên nội dung đã lưu
            </label>
            <Button size="sm" type="button" onClick={generate} disabled={loading} className="ml-auto">
              {loading ? 'AI đang viết…' : draft ? 'Viết lại' : 'Soạn bản nháp'}
            </Button>
          </div>

          {draft && (
            <DraftReview content={draft} hasValue={!!value.trim()} useLabel="Dùng bản nháp"
              onDiscard={() => setDraft(null)} onApply={apply} />
          )}
          <p className="text-[11px] text-ink-3">AI có thể sai — hãy kiểm tra kiến thức và ví dụ code trước khi xuất bản.</p>
        </div>
      )}

      {tab === 'edit' ? (
        <textarea aria-labelledby={labelId} value={value} onChange={(e) => onChange(e.target.value)} rows={8}
          placeholder={'## Mục tiêu bài học\n\n- …\n\n```js\nconsole.log("Hello LearningJS");\n```'}
          className={cn(inputCls, 'font-mono resize-y')} />
      ) : (
        <div className="min-h-[120px] max-h-96 overflow-y-auto p-4 rounded-lg border border-edge bg-bg">
          {value.trim() ? <LessonProse content={value} /> : <p className="text-[12px] text-ink-3">Chưa có nội dung</p>}
        </div>
      )}
    </div>
  );
}
