import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, PencilLine, Play, RotateCcw, Square } from 'lucide-react';
import { copyText } from '@/lib/copy-text';
import { cn } from '@/lib/utils';
import { highlightJs } from '@/components/ai/highlight.jsx';
import { prepareJs, runJs } from './run-js.js';

const CodeEditor = lazy(() => import('@/components/exercise/code-editor.jsx'));

const JS_LANGS = new Set(['js', 'javascript', 'mjs', 'cjs', 'node']);
const LANG_LABEL = {
  js: 'JavaScript', javascript: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', node: 'Node.js', jsx: 'JSX',
  ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX', json: 'JSON', html: 'HTML', css: 'CSS', bash: 'Terminal', sh: 'Terminal', sql: 'SQL',
};
const OUTPUT_CLS = { warn: 'text-[#FBBF24]', error: 'text-[#FCA5A5]', throw: 'text-[#FCA5A5]', echo: 'text-[#C4B5FD]' };
const barBtn = 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12px] font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-[#93B6FF]';

/** Tách kết quả tô màu (mảng phẳng có '\n') thành từng dòng để đánh số và làm nổi dòng đang chạy. */
function toLines(source, lang) {
  const parts = highlightJs(source, lang);
  if (!parts) return source.split('\n').map((l) => [l]);
  const lines = [[]];
  for (const part of parts) {
    if (part === '\n') lines.push([]);
    else lines.at(-1).push(part);
  }
  return lines;
}

/**
 * Khối code trong tài liệu: luôn nền tối, đánh số dòng, sao chép.
 * Ví dụ JavaScript tự đủ thì CHẠY và SỬA được ngay tại chỗ; mỗi dòng kết quả gắn với dòng code sinh ra nó.
 */
export function LessonCode({ source, lang }) {
  const key = String(lang ?? '').toLowerCase();
  const [draft, setDraft] = useState(null); // null = đang xem bản gốc
  const [editing, setEditing] = useState(false);
  const [run, setRun] = useState(null); // { status: 'running' | 'done' | 'timeout' | 'crash' | 'invalid', out: [] }
  const [activeLine, setActiveLine] = useState(null);
  const [copied, setCopied] = useState(false);
  const stopRef = useRef(null);
  const copyTimer = useRef(null);

  const code = draft ?? source;
  const canRun = useMemo(() => JS_LANGS.has(key) && prepareJs(source).runnable, [key, source]);
  const lines = useMemo(() => toLines(code, key), [code, key]);
  const changed = draft !== null && draft !== source;

  const stop = useCallback(() => { stopRef.current?.(); stopRef.current = null; }, []);
  useEffect(() => () => { stop(); clearTimeout(copyTimer.current); }, [stop]);

  const execute = () => {
    stop();
    setActiveLine(null);
    const prepared = prepareJs(code);
    if (!prepared.runnable) {
      let reason = 'Chưa có gì để in ra. Thêm console.log(…) rồi chạy lại.';
      if (prepared.syntaxErrorLine) reason = `Sai cú pháp ở dòng ${prepared.syntaxErrorLine}. Sửa lại rồi chạy tiếp.`;
      else if (prepared.missing?.length) reason = `Không chạy được ở đây: ${prepared.missing.join(', ')} chưa được khai báo.`;
      setRun({ status: 'invalid', out: [], reason });
      return;
    }
    setRun({ status: 'running', out: [] });
    stopRef.current = runJs(prepared.source, {
      onOutput: (row) => setRun((r) => (r ? { ...r, out: [...r.out, row] } : r)),
      onEnd: (status) => { stopRef.current = null; setRun((r) => (r ? { ...r, status } : r)); },
    });
  };
  const halt = () => { stop(); setRun((r) => (r ? { ...r, status: 'stopped' } : r)); };
  const reset = () => { stop(); setDraft(null); setEditing(false); setRun(null); };
  const copy = async () => {
    if (!(await copyText(code))) return;
    setCopied(true);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1600);
  };

  const running = run?.status === 'running';

  return (
    <figure data-toc-code className="my-7 overflow-hidden rounded-lg border border-white/10 bg-[#111318] text-slate-200 scroll-mt-6 [font-variant-ligatures:none]">
      <figcaption className="flex flex-wrap items-center gap-x-1 border-b border-white/10 bg-[#16181D] py-1.5 pl-4 pr-1.5">
        <span className="mr-auto text-[12px] text-slate-400">
          {LANG_LABEL[key] ?? (lang || 'Code')}{changed && <span className="text-slate-300"> (đã sửa)</span>}
        </span>
        {canRun && (changed || editing) && (
          <button type="button" onClick={reset} className={barBtn}>
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Về bản gốc
          </button>
        )}
        {canRun && !editing && (
          <button type="button" onClick={() => { setDraft(code); setEditing(true); }} className={barBtn}>
            <PencilLine className="w-3.5 h-3.5" aria-hidden="true" /> Sửa
          </button>
        )}
        <button type="button" onClick={copy} className={barBtn}>
          {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
          {copied ? 'Đã chép' : 'Chép'}
        </button>
        {canRun && (
          <button type="button" onClick={running ? halt : execute}
            className={cn(barBtn, 'ml-1 border border-[#6EA8FE]/45 bg-[#6EA8FE]/10 text-[#A9C8FF] hover:bg-[#6EA8FE]/20 hover:text-white')}>
            {running ? <Square className="w-3 h-3 fill-current" aria-hidden="true" /> : <Play className="w-3 h-3 fill-current" aria-hidden="true" />}
            {running ? 'Dừng' : run ? 'Chạy lại' : 'Chạy code'}
          </button>
        )}
      </figcaption>

      {editing ? (
        <Suspense fallback={<CodeLines lines={lines} />}>
          <CodeEditor value={code} onChange={setDraft} alwaysDark height="auto" ariaLabel="Sửa code ví dụ"
            className="[&_.cm-editor]:!bg-transparent [&_.cm-gutters]:!bg-[#111318] [&_.cm-gutters]:!border-0 [&_.cm-gutters]:pl-3 [&_.cm-gutters]:pr-2 [&_.cm-activeLineGutter]:!bg-transparent [&_.cm-activeLine]:!bg-white/5 [&_.cm-content]:!py-4 [&_.cm-scroller]:!font-mono [&_.cm-scroller]:!leading-[1.7]" />
        </Suspense>
      ) : (
        <CodeLines lines={lines} activeLine={activeLine} />
      )}

      {run && (
        <div role="log" aria-live="polite" aria-label="Kết quả chạy code" className="border-t border-white/10 bg-black/30 px-4 py-3 font-mono text-[13px] leading-[1.7]">
          {run.out.map((row, i) => (
            // Chuột, bàn phím hay chạm đều làm nổi dòng code đã sinh ra kết quả này
            <button key={i} type="button" disabled={!row.line} onClick={() => setActiveLine(row.line)}
              onMouseEnter={() => setActiveLine(row.line)} onMouseLeave={() => setActiveLine(null)}
              onFocus={() => setActiveLine(row.line)} onBlur={() => setActiveLine(null)}
              className="-mx-2 flex w-[calc(100%+1rem)] select-text [font-variant-ligatures:none] gap-3 rounded px-2 text-left enabled:hover:bg-white/5 focus-visible:outline-offset-[-2px] focus-visible:outline-[#93B6FF]">
              <span className="w-14 shrink-0 select-none text-slate-400">{row.line ? `dòng ${row.line}` : ''}</span>
              <span className={cn('min-w-0 whitespace-pre-wrap break-words', OUTPUT_CLS[row.kind] ?? 'text-slate-100')}>
                {row.kind === 'throw' && <span className="sr-only">Lỗi: </span>}{row.text}
              </span>
            </button>
          ))}
          <RunStatus run={run} />
        </div>
      )}
    </figure>
  );
}

function RunStatus({ run }) {
  let text = null;
  if (run.status === 'running') text = 'Đang chạy…';
  else if (run.status === 'invalid') text = run.reason;
  else if (run.status === 'timeout') text = 'Đã dừng sau 5 giây. Code có thể đang lặp vô hạn hoặc hẹn giờ quá lâu.';
  else if (run.status === 'stopped') text = 'Đã dừng.';
  else if (run.status === 'crash') text = 'Trình duyệt không chạy được đoạn code này.';
  else if (!run.out.length) text = 'Chạy xong, không in ra gì. Bấm “Sửa” rồi thêm console.log(…) để xem giá trị.';
  else if (run.out.at(-1).cut) text = 'Chỉ hiện 200 dòng đầu.';
  return text && <p className="font-sans text-[13px] text-slate-400">{text}</p>;
}

function CodeLines({ lines, activeLine }) {
  return (
    // tabIndex: vùng cuộn ngang phải cuộn được bằng bàn phím
    <pre tabIndex={0} aria-label="Mã nguồn" className="overflow-x-auto py-4 font-mono text-[13px] leading-[1.7] focus-visible:outline-offset-[-2px] focus-visible:outline-[#93B6FF]">
      <code className="code-hl block w-max min-w-full">
        {lines.map((parts, i) => (
          <span key={i} data-n={i + 1}
            className={cn(
              'block pr-5 transition-colors before:mr-4 before:inline-block before:w-9 before:select-none before:text-right before:text-slate-500 before:content-[attr(data-n)]',
              activeLine === i + 1 && 'bg-[#6EA8FE]/20 before:text-slate-200',
            )}>
            {parts}{'\n'}
          </span>
        ))}
      </code>
    </pre>
  );
}
