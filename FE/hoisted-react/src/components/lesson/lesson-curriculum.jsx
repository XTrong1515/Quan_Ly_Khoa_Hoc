import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Lock } from 'lucide-react';
import { Progress } from '@/components/ui/progress.jsx';
import { cn } from '@/lib/utils';

/** Danh sách bài của khóa: tiến độ, bài đang học, và bài bị bỏ qua (gọi tên kèm lối quay lại). */
export function LessonCurriculum({ sections, currentLessonId, skipped, visible, onSelect }) {
  const listRef = useRef(null);
  const lessons = useMemo(() => sections.flatMap((s) => s.lessons), [sections]);
  const skippedIds = useMemo(() => new Set(skipped.map((l) => l.id)), [skipped]);
  const done = lessons.filter((l) => l.isCompleted).length;
  const pct = lessons.length ? Math.round((done / lessons.length) * 100) : 0;

  // Bài đang học luôn nằm trong vùng nhìn thấy (khóa dài)
  useEffect(() => {
    const list = listRef.current;
    const current = list?.querySelector('[aria-current="page"]');
    if (!list || !current) return;
    const top = current.offsetTop;
    if (top < list.scrollTop || top > list.scrollTop + list.clientHeight - 60) {
      list.scrollTop = Math.max(0, top - list.clientHeight / 3);
    }
  }, [currentLessonId, visible]);

  return (
    <>
      <div className="shrink-0 border-b border-line px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="whitespace-nowrap text-[14px] font-semibold text-ink">Nội dung khóa học</h2>
          <span className="whitespace-nowrap text-[13px] tabular-nums text-ink-3">{done}/{lessons.length} bài · {pct}%</span>
        </div>
        <Progress value={pct} className="mt-2.5" />
        {skipped.length > 0 && (
          <button type="button" onClick={() => onSelect(skipped[0].id)}
            className="press mt-3 flex w-full items-center gap-2 rounded-md border border-warn/30 bg-warn/5 px-3 py-2 text-left text-[13px] leading-snug text-ink hover:bg-warn/10">
            <span className="min-w-0 flex-1">
              <span className="font-medium text-warn">{skipped.length} bài bị bỏ qua.</span> Học “{skipped[0].title}”
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
          </button>
        )}
      </div>

      <div ref={listRef} className="relative flex-1 overflow-y-auto">
        {sections.map((section) => (
          <Section key={section.id ?? 'none'} section={section} currentLessonId={currentLessonId} skippedIds={skippedIds} onSelect={onSelect} />
        ))}
      </div>
    </>
  );
}

function Section({ section, currentLessonId, skippedIds, onSelect }) {
  const hasCurrent = section.lessons.some((l) => l.id === currentLessonId);
  const hasSkipped = section.lessons.some((l) => skippedIds.has(l.id));
  const [open, setOpen] = useState(hasCurrent || hasSkipped);
  // Chuyển sang bài thuộc phần khác → tự mở phần đó
  useEffect(() => { if (hasCurrent) setOpen(true); }, [hasCurrent]);
  const done = section.lessons.filter((l) => l.isCompleted).length;

  return (
    <div className="border-b border-line">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-bg-2">
        <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold text-ink">{section.title}</span>
        <span className="shrink-0 text-[12px] tabular-nums text-ink-3">{done}/{section.lessons.length}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <ol className="pb-2">
          {section.lessons.map((lesson, i) => (
            <LessonRow key={lesson.id} lesson={lesson} isCurrent={lesson.id === currentLessonId} isSkipped={skippedIds.has(lesson.id)}
              isLast={i === section.lessons.length - 1} onSelect={onSelect} />
          ))}
        </ol>
      )}
    </div>
  );
}

function LessonRow({ lesson, isCurrent, isSkipped, isLast, onSelect }) {
  const meta = [
    lesson.durationMinutes > 0 && `${lesson.durationMinutes} phút`,
    lesson.hasExercise && 'Bài tập',
    lesson.hasQuiz && 'Quiz',
  ].filter(Boolean).join(' · ');

  return (
    <li>
      <button type="button" onClick={() => onSelect(lesson.id)} aria-current={isCurrent ? 'page' : undefined}
        className={cn('relative flex w-full items-start gap-3 px-4 py-2 text-left transition-colors', isCurrent ? 'bg-accent/10' : 'hover:bg-bg-2')}>
        {/* Đường nối các bài trong phần: xanh khi đã học xong bài đó */}
        {!isLast && (
          <span aria-hidden="true" className={cn('absolute -bottom-2 left-[25px] top-7 w-px', lesson.isCompleted ? 'bg-success' : 'bg-edge')} />
        )}
        <span aria-hidden="true" className={cn(
          'mt-px grid h-[19px] w-[19px] shrink-0 place-items-center rounded-full border',
          lesson.isCompleted ? 'border-success bg-success text-success-ink'
            : isCurrent ? 'border-accent bg-bg-1'
              : isSkipped ? 'border-dashed border-warn bg-bg-1'
                : lesson.locked ? 'border-edge bg-bg-2 text-ink-3' : 'border-ink-3/60 bg-bg-1',
        )}>
          {lesson.locked ? <Lock className="h-2.5 w-2.5" strokeWidth={2.5} /> : lesson.isCompleted ? <Check className="h-3 w-3" strokeWidth={3} /> : isCurrent && <span className="h-2 w-2 rounded-full bg-accent" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-[13px] leading-snug', isCurrent ? 'font-semibold text-ink' : lesson.locked ? 'text-ink-3' : 'text-ink-2')}>{lesson.title}</span>
          <span className="mt-0.5 block text-[12px] leading-snug text-ink-3">
            {isSkipped && <span className="font-medium text-warn">Chưa học{meta && ' · '}</span>}{meta}
          </span>
          <span className="sr-only">{lesson.isCompleted ? 'Đã hoàn thành' : lesson.locked ? 'Chưa mở, cần học xong bài trước' : ''}</span>
        </span>
        {/* Chỉ admin / giảng viên sở hữu nhận được bài đã ẩn trong mục lục */}
        {lesson.hidden && (
          <span className="shrink-0 rounded-sm border border-edge bg-bg-3 px-1 text-[11px] font-medium text-ink-2" title="Học viên không thấy bài này">Ẩn</span>
        )}
      </button>
    </li>
  );
}
