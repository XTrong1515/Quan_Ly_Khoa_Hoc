import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import { Play, Send, RotateCcw, Trophy, Sparkles, Lightbulb, History, BookOpenCheck, Lock, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { cn } from '@/lib/utils';
import { ExerciseResults, errorLineOf, STATUS_LABELS } from './exercise-results.jsx';
import { CodeReviewPanel } from './code-review-panel.jsx';
import { askConfirm } from '@/lib/confirm';

const CodeEditor = lazy(() => import('./code-editor.jsx'));

export const exerciseQueryKey = (lessonId) => ['lesson-exercise', String(lessonId)];

// Bản nháp gắn theo người dùng: chung máy thì người đăng nhập sau không thấy (và không nộp nhầm) code của người trước
const draftKey = (userId, exerciseId) => `hoisted.exercise.${userId ?? 'anon'}.${exerciseId}`;
const readDraft = (userId, id) => { try { return localStorage.getItem(draftKey(userId, id)); } catch { return null; } };
const writeDraft = (userId, id, code) => { try { localStorage.setItem(draftKey(userId, id), code); } catch { /* bỏ qua */ } };
// Số gợi ý đã mở — chỉ là ghi nhớ trên máy, không ảnh hưởng điểm
const hintsKey = (userId, exerciseId) => `hoisted.exercise.hints.${userId ?? 'anon'}.${exerciseId}`;
const readHints = (userId, id) => { try { return Number(localStorage.getItem(hintsKey(userId, id))) || 0; } catch { return 0; } };
const MAX_CUSTOM = 5;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
const MOD = isMac ? '⌘' : 'Ctrl';

const COMPARE_NOTES = {
  float: 'Kết quả số thực được chấp nhận sai số nhỏ (1e-6), ví dụ 0.1 + 0.2 vẫn tính là 0.3.',
  unordered: 'Mảng kết quả không cần đúng thứ tự — chỉ cần đủ và đúng các phần tử.',
};

const formatTime = (v) => new Date(v).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

const MARKDOWN_CLS = 'text-[14px] text-ink-2 leading-[1.7] [&_p]:mb-3 [&_h1]:text-ink [&_h2]:text-ink [&_h3]:text-ink [&_h1]:font-display [&_h2]:font-display [&_h1]:font-semibold [&_h2]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_code]:font-mono [&_code]:text-[13px] [&_code]:bg-bg-2 [&_code]:px-1 [&_code]:rounded [&_pre]:bg-bg-2 [&_pre]:p-3 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap [&_pre]:break-words [&_pre]:text-[13px] [&_pre_code]:bg-transparent [&_pre_code]:p-0';

/** Khung làm bài tập lập trình của học viên: đề bài | editor | kết quả chấm. */
export function ExerciseWorkspace({ lessonId, onSolved }) {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: exerciseQueryKey(lessonId),
    queryFn: () => api.get(`/api/lessons/${lessonId}/exercise`).then((r) => r.data),
  });
  const exercise = data?.exercise;
  const userId = useAuth((s) => s.user?.id);

  const [code, setCode]     = useState('');
  const [result, setResult] = useState(null);
  const [label, setLabel]   = useState('');
  const [review, setReview] = useState(null);
  const [tab, setTab]       = useState('problem');
  const [hintsShown, setHintsShown] = useState(0);
  const [customInputs, setCustomInputs] = useState([]);
  const loadedFor = useRef(null);

  // Code ban đầu: bản nháp trên máy → bài nộp gần nhất → code mẫu
  useEffect(() => {
    if (!exercise || loadedFor.current === exercise.id) return;
    loadedFor.current = exercise.id;
    setCode(readDraft(userId, exercise.id) ?? exercise.lastSubmission?.code ?? exercise.starterCode ?? '');
    setResult(null);
    setReview(null);
    setTab('problem');
    setHintsShown(readHints(userId, exercise.id));
    setCustomInputs([]);
  }, [exercise, userId]);

  const showHint = () => {
    const n = Math.min(hintsShown + 1, exercise?.hints?.length ?? 0);
    setHintsShown(n);
    try { localStorage.setItem(hintsKey(userId, exercise.id), String(n)); } catch { /* bỏ qua */ }
  };

  const submissionsQuery = useQuery({
    queryKey: [...exerciseQueryKey(lessonId), 'submissions'],
    queryFn: () => api.get(`/api/lessons/${lessonId}/exercise/submissions`).then((r) => r.data.submissions),
    enabled: tab === 'history',
  });

  const handleChange = (value) => {
    setCode(value);
    if (exercise) writeDraft(userId, exercise.id, value);
  };

  const runMutation = useMutation({
    mutationFn: () => {
      const inputs = customInputs.map((t) => t.trim()).filter(Boolean);
      return api.post(`/api/lessons/${lessonId}/exercise/run`, inputs.length ? { code, customInputs: inputs } : { code }).then((r) => r.data);
    },
    onSuccess: (res) => { setResult(res); setLabel('Chạy thử'); setReview(null); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa chạy được code. Code của bạn vẫn còn — thử lại sau giây lát.')),
  });

  const submitMutation = useMutation({
    mutationFn: () => api.post(`/api/lessons/${lessonId}/exercise/submit`, { code }).then((r) => r.data),
    onSuccess: (res) => {
      setResult(res);
      setLabel('Nộp bài');
      setReview(null);
      qc.invalidateQueries({ queryKey: exerciseQueryKey(lessonId) });
      if (res.status === 'ACCEPTED') {
        toast.success(res.lessonCompleted ? 'Chính xác! Bài học đã được đánh dấu hoàn thành.' : 'Chính xác! Tất cả test đều đúng.');
        onSolved?.(res);
      }
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa nộp được bài. Code của bạn vẫn còn — thử lại sau giây lát.')),
  });

  // AI nhận xét: chạy toàn bộ test (không tính là lần nộp) + AI giải thích lỗi theo dòng, không đưa lời giải
  const reviewMutation = useMutation({
    mutationFn: () => api.post(`/api/lessons/${lessonId}/exercise/review`, { code }, { timeout: 120_000 }).then((r) => r.data),
    onSuccess: (res) => { setReview(res); setResult(res.result); setLabel('Chấm thử để AI nhận xét'); },
    onError: (err) => toast.error(apiMessage(err, 'AI chưa nhận xét được lúc này. Code của bạn vẫn còn — thử lại sau.')),
  });

  const busy = runMutation.isPending || submitMutation.isPending || reviewMutation.isPending;
  // Phím tắt trong editor (như LeetCode): Ctrl/⌘ + Enter chạy thử, + Shift nộp bài
  const shortcuts = [
    { key: 'Mod-Enter', run: () => { if (!busy) runMutation.mutate(); } },
    { key: 'Mod-Shift-Enter', run: () => { if (!busy) submitMutation.mutate(); } },
  ];
  const errorLine = errorLineOf(result);
  const openSubmission = async (s) => {
    if (s.code === code) return;
    if (!(await askConfirm({ title: 'Mở lại code của lần nộp này?', body: 'Code đang có trong editor sẽ bị thay thế.', confirmLabel: 'Mở lại code' }))) return;
    handleChange(s.code);
    setTab('problem');
  };

  if (isLoading) return <p className="p-6 text-[12px] text-ink-3">Đang tải bài tập…</p>;
  if (isError) {
    return (
      <div className="p-6 text-center">
        <p className="text-sm text-ink-2 mb-3">Không tải được đề bài. Kiểm tra kết nối rồi thử lại.</p>
        <button type="button" onClick={() => refetch()} className="text-sm text-accent font-semibold hover:underline">Thử lại</button>
      </div>
    );
  }
  if (!exercise) return null;

  return (
    // Desktop: 2 cột cao bằng khung cha (mỗi cột tự cuộn). Điện thoại: xếp dọc theo dòng chảy trang, editor cao cố định
    <div className="flex flex-col lg:grid lg:h-full lg:grid-cols-[minmax(320px,40%)_1fr] bg-bg lg:min-h-0">
      {/* Đề bài | Gợi ý | Bài đã nộp | Lời giải */}
      <section className="lg:min-h-0 lg:overflow-y-auto border-b lg:border-b-0 lg:border-r border-line">
        <div role="tablist" aria-label="Thông tin bài tập" className="flex gap-1 px-3 pt-2 border-b border-line bg-bg-1 overflow-x-auto sticky top-0 z-10">
          {[
            ['problem', 'Đề bài', null],
            ...(exercise.hints?.length ? [['hints', `Gợi ý (${hintsShown}/${exercise.hints.length})`, Lightbulb]] : []),
            ['history', `Bài đã nộp${exercise.attempts ? ` (${exercise.attempts})` : ''}`, History],
            ['solution', 'Lời giải mẫu', exercise.solutionCode ? BookOpenCheck : Lock],
          ].map(([id, text, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn('flex items-center gap-1.5 px-2.5 py-2 text-[12px] whitespace-nowrap border-b-2 -mb-px',
                tab === id ? 'border-accent text-ink font-semibold' : 'border-transparent text-ink-3 hover:text-ink')}>
              {Icon && <Icon className="w-3.5 h-3.5" />}{text}
            </button>
          ))}
        </div>
        <div className="p-4 sm:p-5" role="tabpanel">
        {tab === 'problem' && (<>
        <div className="flex items-start justify-between gap-3 mb-3">
          <h2 className="font-display font-semibold text-[17px] leading-snug text-ink">{exercise.title}</h2>
          {exercise.solved && (
            <span className="flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-sm border border-edge bg-success text-success-ink font-semibold shrink-0">
              <Trophy className="w-3 h-3" /> Đã giải
            </span>
          )}
        </div>
        <div className={MARKDOWN_CLS}><ReactMarkdown>{exercise.descriptionMd}</ReactMarkdown></div>

        <h3 className="mt-5 mb-2 text-[13px] font-semibold text-ink">Ví dụ</h3>
        <div className="space-y-2">
          {exercise.publicTests.map((t) => (
            <div key={t.index} className="font-mono text-[12px] bg-bg-2 rounded-lg px-3 py-2 whitespace-pre-wrap break-words">
              <span className="text-ink-3">{exercise.functionName}(</span>
              <span className="text-ink">{t.input}</span>
              <span className="text-ink-3">) → </span>
              <span className="text-accent">{t.expected}</span>
            </div>
          ))}
        </div>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-ink-3">Test ẩn</dt><dd className="text-ink-2 tabular-nums">{exercise.hiddenCount} test, chỉ chấm khi nộp bài</dd>
          <dt className="text-ink-3">Giới hạn</dt><dd className="text-ink-2 tabular-nums">{exercise.timeLimitMs} ms / test</dd>
          <dt className="text-ink-3">Đã nộp</dt><dd className="text-ink-2 tabular-nums">{exercise.attempts} lần{exercise.bestScore !== null && exercise.bestScore !== undefined && !exercise.solved ? ` · tốt nhất ${exercise.bestScore} điểm` : ''}</dd>
          {exercise.hiddenNames?.length > 0 && (<>
            <dt className="text-ink-3">Trường hợp</dt><dd className="text-ink-2">{exercise.hiddenNames.join(', ')}</dd>
          </>)}
          <dt className="text-ink-3">Phím tắt</dt><dd className="text-ink-2"><kbd className="font-mono">{MOD}+Enter</kbd> chạy thử · <kbd className="font-mono">{MOD}+Shift+Enter</kbd> nộp bài</dd>
        </dl>
        {COMPARE_NOTES[exercise.compareMode] && <p className="mt-3 text-[12px] text-ink-3">{COMPARE_NOTES[exercise.compareMode]}</p>}
        </>)}

        {tab === 'hints' && (
          <div className="space-y-3">
            <p className="text-[12px] text-ink-3">Gợi ý do giảng viên viết, mở từng bước. Thử tự làm trước khi mở gợi ý tiếp theo.</p>
            {exercise.hints.slice(0, hintsShown).map((h, i) => (
              <div key={i} className="border border-edge rounded-lg px-3 py-2.5 bg-bg-1">
                <p className="font-mono text-[11px] text-ink-3 mb-1">Gợi ý {i + 1}</p>
                <div className={MARKDOWN_CLS}><ReactMarkdown>{h}</ReactMarkdown></div>
              </div>
            ))}
            {hintsShown < exercise.hints.length && (
              <Button size="sm" variant="ghost" onClick={showHint}>
                <Lightbulb className="w-3.5 h-3.5" /> Mở gợi ý {hintsShown + 1}
              </Button>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div>
            {submissionsQuery.isLoading && <p className="text-[12px] text-ink-3">Đang tải…</p>}
            {submissionsQuery.isError && (
              <p className="text-[12px] text-ink-2">Không tải được lịch sử nộp bài. <button type="button" className="text-accent font-semibold hover:underline" onClick={() => submissionsQuery.refetch()}>Thử lại</button></p>
            )}
            {submissionsQuery.data?.length === 0 && <p className="text-[12px] text-ink-3">Bạn chưa nộp bài lần nào.</p>}
            {submissionsQuery.data?.length > 0 && (
              <ul className="divide-y divide-line border border-edge rounded-lg">
                {submissionsQuery.data.map((s) => {
                  const ok = s.status === 'ACCEPTED';
                  return (
                    <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-[12px]">
                      <span className={cn('font-semibold', ok ? 'text-success' : 'text-danger')}>{STATUS_LABELS[s.status]?.text.split(' — ')[0] ?? s.status}</span>
                      <span className="font-mono text-ink-3 tabular-nums">{s.passed}/{s.total} · {s.score} điểm</span>
                      <span className="text-ink-3 tabular-nums">{formatTime(s.createdAt)}</span>
                      <button type="button" onClick={() => openSubmission(s)} className="ml-auto text-accent font-semibold hover:underline">Mở code</button>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-2 text-[11px] text-ink-3">Hiện 20 lần nộp gần nhất.</p>
          </div>
        )}

        {tab === 'solution' && (exercise.solutionCode ? (
          <div className="space-y-2">
            <p className="text-[12px] text-ink-3">Bạn đã giải đúng — so cách làm của mình với lời giải của giảng viên. Không có cách làm duy nhất đúng.</p>
            <div className="border border-edge rounded-lg overflow-hidden">
              <Suspense fallback={<p className="p-3 font-mono text-[12px] text-ink-3">Đang tải…</p>}>
                <CodeEditor ariaLabel="Lời giải mẫu" value={exercise.solutionCode} readOnly height="auto" language={exercise.language} />
              </Suspense>
            </div>
          </div>
        ) : (
          <div className="text-center py-8">
            <Lock className="w-5 h-5 mx-auto text-ink-3 mb-2" />
            <p className="text-[13px] text-ink-2">Lời giải mẫu mở sau khi bạn nộp bài đạt tất cả test.</p>
            <p className="text-[12px] text-ink-3 mt-1">{exercise.hints?.length ? 'Đang kẹt? Xem tab Gợi ý hoặc bấm "AI nhận xét".' : 'Đang kẹt? Bấm "AI nhận xét" để được chỉ chỗ sai.'}</p>
          </div>
        ))}
        </div>
      </section>

      {/* Editor + kết quả */}
      <section className="lg:min-h-0 flex flex-col">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-line bg-bg-1">
          <span className="font-mono text-[11px] text-ink-3">{exercise.language === 'typescript' ? 'solution.ts' : 'solution.js'}</span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (await askConfirm({ title: 'Khôi phục code mẫu?', body: 'Phần bạn đã viết sẽ bị xóa khỏi editor.', confirmLabel: 'Khôi phục code mẫu' })) handleChange(exercise.starterCode ?? '');
              }}
              className="flex items-center gap-1 px-2 py-1 rounded text-[12px] text-ink-3 hover:text-ink hover:bg-bg-2"
              title="Khôi phục code mẫu">
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <Button size="sm" variant="ghost" onClick={() => reviewMutation.mutate()} disabled={busy || !code.trim()}
              title="AI chỉ ra chỗ sai theo dòng và gợi ý cách sửa — không viết lời giải, không tính là một lần nộp">
              <Sparkles className="w-3.5 h-3.5" /> {reviewMutation.isPending ? 'AI đang xem…' : 'AI nhận xét'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => runMutation.mutate()} disabled={busy} title={`${MOD}+Enter`}>
              <Play className="w-3.5 h-3.5" /> {runMutation.isPending ? 'Đang chạy…' : 'Chạy thử'}
            </Button>
            <Button size="sm" onClick={() => submitMutation.mutate()} disabled={busy} title={`${MOD}+Shift+Enter`}>
              <Send className="w-3.5 h-3.5" /> {submitMutation.isPending ? 'Đang chấm…' : 'Nộp bài'}
            </Button>
          </div>
        </div>

        {/* Editor lấp đầy phần còn lại; nền editor kéo hết chiều cao thay vì dừng ở dòng code cuối */}
        <div className={cn('h-[360px] lg:h-auto lg:min-h-[200px] overflow-hidden', result ? 'lg:flex-[3]' : 'lg:flex-1')}>
          <Suspense fallback={<p className="p-4 font-mono text-[12px] text-ink-3">Đang tải editor…</p>}>
            <CodeEditor ariaLabel={`Code lời giải: ${exercise.title ?? 'bài tập'}`} value={code} onChange={handleChange} className="h-full" language={exercise.language}
              errorLine={errorLine} shortcuts={shortcuts} />
          </Suspense>
        </div>

        {/* Kết quả: chỉ chiếm chỗ khi đã chạy / nộp */}
        <div className={cn('border-t border-line p-3 overflow-y-auto', result && 'lg:flex-[2] lg:min-h-0')}>
          <CustomInputs functionName={exercise.functionName} example={exercise.publicTests[0]?.input}
            values={customInputs} onChange={setCustomInputs} disabled={busy} />
          {review && <CodeReviewPanel key={review.reviewId} lessonId={lessonId} data={review} />}
          {result
            ? <ExerciseResults result={result} title={label} />
            : <p className="text-[12px] text-ink-3">"Chạy thử" chạy các ví dụ (và input bạn tự nhập) · "Nộp bài" chấm cả test ẩn</p>}
        </div>
      </section>
    </div>
  );
}

/**
 * Input tự nhập (như "Custom testcase" của LeetCode): mỗi ô là danh sách tham số, viết giống phần ví dụ.
 * Kết quả đúng do server tính bằng lời giải mẫu — học viên chỉ thấy output, không thấy lời giải.
 */
function CustomInputs({ functionName, example, values, onChange, disabled }) {
  const update = (i, v) => onChange(values.map((x, j) => (j === i ? v : x)));
  return (
    <div className="mb-3">
      {values.map((v, i) => (
        <div key={i} className="flex items-center gap-1.5 mb-1.5 font-mono text-[12px]">
          <span className="text-ink-3 shrink-0">{functionName}(</span>
          <input value={v} onChange={(e) => update(i, e.target.value)} disabled={disabled}
            aria-label={`Input tự nhập ${i + 1}: các tham số của ${functionName}`}
            placeholder={example ?? '1, 2'} className="field font-mono text-[12px] py-1 min-w-0 flex-1" />
          <span className="text-ink-3 shrink-0">)</span>
          <button type="button" onClick={() => onChange(values.filter((_, j) => j !== i))} aria-label={`Bỏ input tự nhập ${i + 1}`}
            className="p-1 rounded text-ink-3 hover:text-danger hover:bg-bg-2"><X className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      {values.length < MAX_CUSTOM && (
        <button type="button" onClick={() => onChange([...values, ''])} disabled={disabled}
          className="flex items-center gap-1 text-[12px] text-accent font-semibold hover:underline disabled:opacity-50">
          <Plus className="w-3.5 h-3.5" /> Tự nhập input để chạy thử
        </button>
      )}
    </div>
  );
}
