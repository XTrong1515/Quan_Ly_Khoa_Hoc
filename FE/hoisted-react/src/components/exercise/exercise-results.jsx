import { CheckCircle2, XCircle, Lock, MinusCircle, Terminal } from 'lucide-react';
import { cn } from '@/lib/utils';

export const STATUS_LABELS = {
  ACCEPTED:      { text: 'Đạt — tất cả test đều đúng', tone: 'success' },
  WRONG_ANSWER:  { text: 'Sai kết quả',                tone: 'danger' },
  RUNTIME_ERROR: { text: 'Lỗi khi chạy',               tone: 'danger' },
  TIME_LIMIT:    { text: 'Quá thời gian cho phép',      tone: 'danger' },
  MEMORY_LIMIT:  { text: 'Vượt giới hạn bộ nhớ',        tone: 'danger' },
  COMPILE_ERROR: { text: 'Lỗi cú pháp / kiểu',          tone: 'danger' },
  PASSED:        { text: 'Đạt',                         tone: 'success' },
  RAN:           { text: 'Đã chạy (không có đáp án để so)', tone: 'muted' },
  SKIPPED:       { text: 'Bỏ qua',                      tone: 'muted' },
};

/** Gợi ý chung theo loại lỗi — giúp người mới biết nên nhìn vào đâu trước khi hỏi AI. */
const NEXT_HINT = {
  WRONG_ANSWER:  'So "mong đợi" với "nhận được" ở test sai đầu tiên. Có thể dùng console.log để xem giá trị trung gian.',
  RUNTIME_ERROR: 'Xem dòng được tô đỏ trong editor: thường là truy cập thuộc tính của undefined / null hoặc gọi hàm chưa có.',
  TIME_LIMIT:    'Kiểm tra vòng lặp có điều kiện dừng không, hoặc thuật toán đang lặp lồng nhau quá nhiều.',
  MEMORY_LIMIT:  'Có thể đệ quy không có điểm dừng hoặc tạo mảng / chuỗi quá lớn.',
  COMPILE_ERROR: 'Sửa lỗi ở dòng được báo trước — code chưa chạy test nào.',
};

const caseLabel = (r) => {
  if (r.custom) return 'Input của bạn';
  const base = r.hidden ? `Test ẩn #${r.index}` : `Test #${r.index}`;
  return r.name ? `${base} · ${r.name}` : base;
};

/** Bảng kết quả chấm — dùng chung cho học viên (test ẩn bị che) và người soạn bài. */
export function ExerciseResults({ result, title }) {
  if (!result) return null;
  const head = STATUS_LABELS[result.status] ?? { text: result.status, tone: 'danger' };
  const graded = result.results?.filter((r) => r.status !== 'RAN') ?? [];
  // Điểm chỉ có nghĩa khi chấm cả test ẩn (nộp bài / AI nhận xét), không phải khi chạy thử vài ví dụ
  const showScore = typeof result.score === 'number' && result.status !== 'ACCEPTED' && result.status !== 'COMPILE_ERROR'
    && graded.length > 1 && graded.some((r) => r.hidden);
  // Test ẩn sai có tên → nói rõ trường hợp nào chưa đúng (không lộ dữ liệu test)
  const failedHidden = result.results?.filter((r) => r.hidden && !r.passed && r.status !== 'SKIPPED' && r.name) ?? [];

  return (
    <div className="space-y-2">
      <div className={cn(
        'flex items-center justify-between gap-3 px-3 py-2 rounded-sm border border-edge text-[13px] font-semibold',
        head.tone === 'success' ? 'bg-success text-success-ink' : head.tone === 'muted' ? 'bg-bg-2 text-ink' : 'bg-danger text-danger-ink',
      )}>
        <span>{title ? `${title}: ` : ''}{head.text}</span>
        <span className="font-mono text-[11px] font-normal text-right">
          {showScore && <strong className="font-semibold">{result.score} điểm · </strong>}
          {result.passed}/{result.total} test · {result.timeMs} ms
        </span>
      </div>

      {result.error && (
        <pre className="font-mono text-[12px] text-danger bg-bg-1 border border-danger rounded-sm px-3 py-2 whitespace-pre-wrap">{result.error}</pre>
      )}

      {NEXT_HINT[result.status] && (
        <p className="text-[12px] text-ink-3 leading-relaxed">{NEXT_HINT[result.status]}</p>
      )}

      {failedHidden.length > 0 && (
        <p className="text-[12px] text-ink-2 bg-bg-1 border border-edge rounded-sm px-3 py-2">
          Chưa đúng ở trường hợp: <strong className="text-ink">{failedHidden.map((r) => r.name).join(', ')}</strong>
        </p>
      )}

      {result.results?.map((r) => {
        const tone = STATUS_LABELS[r.status]?.tone ?? 'danger';
        const Icon = r.custom ? Terminal : r.hidden && !r.input ? Lock : tone === 'success' ? CheckCircle2 : tone === 'muted' ? MinusCircle : XCircle;
        return (
          <div key={r.index} className="border border-edge rounded-lg px-3 py-2 text-[12px]">
            <div className="flex items-center gap-2">
              <Icon className={cn('w-3.5 h-3.5 shrink-0',
                tone === 'success' ? 'text-success' : tone === 'muted' ? 'text-ink-3' : 'text-danger')} />
              <span className="font-medium text-ink">{caseLabel(r)}</span>
              <span className="text-ink-3">{STATUS_LABELS[r.status]?.text ?? r.status}</span>
              <span className="ml-auto font-mono text-[11px] text-ink-3">{r.timeMs} ms</span>
            </div>
            {r.input !== undefined && (
              <dl className="mt-1.5 grid grid-cols-[72px_1fr] gap-x-2 gap-y-0.5 font-mono text-[12px]">
                <dt className="text-ink-3">input</dt><dd className="text-ink-2 break-all">{r.input}</dd>
                {r.expected !== null && r.expected !== undefined && (
                  <><dt className="text-ink-3">mong đợi</dt><dd className="text-ink-2 break-all">{r.expected}</dd></>
                )}
                {r.actual !== null && r.actual !== undefined && (
                  <><dt className="text-ink-3">nhận được</dt><dd className={cn('break-all', r.status === 'RAN' ? 'text-ink' : r.passed ? 'text-success' : 'text-danger')}>{r.actual}</dd></>
                )}
                {r.error && <><dt className="text-ink-3">lỗi</dt><dd className="text-danger break-all">{r.error}</dd></>}
              </dl>
            )}
            {r.logs?.length > 0 && (
              <pre className="mt-1.5 font-mono text-[11px] text-ink-3 bg-bg-2 rounded px-2 py-1 whitespace-pre-wrap max-h-24 overflow-auto">
                {r.logs.join('\n')}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Dòng cần tô đỏ trong editor: lỗi cú pháp, hoặc lỗi khi chạy ở test công khai / tự nhập đầu tiên. */
export function errorLineOf(result) {
  if (!result) return null;
  if (result.errorLine) return result.errorLine;
  return result.results?.find((r) => !r.passed && r.line)?.line ?? null;
}
