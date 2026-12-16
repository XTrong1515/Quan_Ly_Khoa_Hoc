import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Lộ trình của bài: Video → Tài liệu → Bài tập → Quiz, theo đúng thứ tự nên học.
 * Số thứ tự đổi thành dấu tick khi xong; phần bắt buộc chưa xong có chấm màu cảnh báo.
 */
export function LessonSteps({ steps, currentId, onSelect, className }) {
  if (steps.length < 2) return null;
  return (
    <nav aria-label="Các phần của bài học" className={className}>
      <ol className="flex items-center justify-center">
        {steps.map((step, i) => {
          const active = step.id === currentId;
          return (
            <li key={step.id} className="flex items-center">
              {i > 0 && <span aria-hidden="true" className={cn('h-px w-2.5 sm:w-6', steps[i - 1].done ? 'bg-success' : 'bg-ink-3/40')} />}
              <button type="button" onClick={() => onSelect(step.id)} aria-current={active ? 'step' : undefined}
                title={step.required && !step.done ? `${step.label}: bắt buộc để hoàn thành bài` : step.label}
                className={cn(
                  'press flex h-9 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium sm:gap-2 sm:px-2.5',
                  active ? 'bg-accent/10 text-accent' : 'text-ink-2 hover:bg-bg-2 hover:text-ink',
                )}>
                <span aria-hidden="true" className={cn(
                  'relative grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold tabular-nums',
                  step.done ? 'border-success bg-success text-success-ink' : active ? 'border-accent bg-accent text-accent-ink' : 'border-ink-3/60',
                )}>
                  {step.done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                  {step.required && !step.done && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-bg-1 bg-warn" />}
                </span>
                <span className="whitespace-nowrap">{step.label}</span>
                <span className="sr-only">{step.done ? ', đã xong' : step.required ? ', bắt buộc, chưa xong' : ', chưa xem hết'}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
