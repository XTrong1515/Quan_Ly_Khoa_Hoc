import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Clock, Paperclip } from 'lucide-react';
import { THUMB_SWATCHES } from '@/components/course-thumb.jsx';
import { readingMinutes } from '@/lib/lesson-text';
import { cn } from '@/lib/utils';
import { LessonProse } from './lesson-prose.jsx';

// Mở ra rồi cuộn vèo tới cuối chưa tính là đã đọc
const MIN_READ_MS = 4_000;

/** Mục lục lấy từ chính tài liệu đã hiển thị: tiêu đề; bài ngắn ít tiêu đề thì thêm các khối code làm mốc. */
function collectToc(root) {
  const heads = [...root.querySelectorAll('h2, h3')];
  const codes = heads.length <= 2 ? [...root.querySelectorAll('[data-toc-code]')] : [];
  const marks = [...heads, ...codes].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  let codeNo = 0;
  const items = marks.map((el, i) => {
    const isCode = el.hasAttribute('data-toc-code');
    if (isCode) codeNo += 1;
    el.id ||= `muc-${i + 1}`;
    return {
      id: el.id, el,
      label: isCode ? (codes.length > 1 ? `Ví dụ ${codeNo}` : 'Ví dụ code') : el.textContent,
      level: isCode || el.tagName === 'H2' ? 2 : 3,
    };
  });
  const hasIntro = root.firstElementChild && marks[0] !== root.firstElementChild;
  if (hasIntro && items.length) {
    root.firstElementChild.id ||= 'mo-dau';
    items.unshift({ id: root.firstElementChild.id, el: root.firstElementChild, label: 'Mở đầu', level: 2 });
  }
  return items;
}

/**
 * Khung đọc tài liệu: băng tiêu đề theo màu bìa khóa học, mục lục bên lề, cột chữ.
 * scrollRef: cột cuộn của trang học. onProgress(0…1): phần tài liệu đã cuộn qua. onRead(): đã tới cuối sau ≥ 4 s.
 */
export function LessonDocument({
  lesson, sectionTitle, position, total, scrollRef, points, onTogglePoint, onProgress, onRead, onDownload, children,
}) {
  const proseRef = useRef(null);
  const [toc, setToc] = useState([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const minutes = useMemo(() => readingMinutes(lesson.content), [lesson.content]);
  const swatch = THUMB_SWATCHES[lesson.courseThumb] ?? THUMB_SWATCHES.indigo;
  const glyph = lesson.courseGlyph || (lesson.courseTitle ?? '').trim().slice(0, 2).toUpperCase();

  // Chữ ("JS", "test") cắt ở mép dưới; cặp ngoặc thì phải thấy đủ đầu trên và dưới, cắt đi là trông như số 0.
  // Ký hiệu dài thu nhỏ để luôn nằm trong khoảng 1/3 bên phải, không chạy dưới tên bài.
  const isBrackets = /^[()[\]{}<>\s]+$/.test(glyph);
  const glyphSize = isBrackets ? 'min(132px, 22cqw)' : `min(300px, ${Math.min(30, 56 / glyph.length)}cqw)`;

  useEffect(() => {
    const root = proseRef.current?.firstElementChild;
    setToc(root ? collectToc(root) : []);
  }, [lesson.content]);

  const callbacks = useRef({});
  callbacks.current = { onProgress, onRead };

  useEffect(() => {
    const scroller = scrollRef.current;
    const prose = proseRef.current;
    if (!scroller || !prose) return undefined;
    const openedAt = Date.now();
    let frame = 0;
    let readTimer = null;
    let reported = false;

    const measure = () => {
      frame = 0;
      const view = scroller.getBoundingClientRect();
      const box = prose.getBoundingClientRect();
      const top = box.top - view.top + scroller.scrollTop;
      const distance = top + box.height - view.height; // quãng phải cuộn để thấy dòng cuối
      const ratio = distance <= 0 ? 1 : Math.min(1, Math.max(0, scroller.scrollTop / distance));
      callbacks.current.onProgress?.(ratio);
      if (ratio >= 0.99 && !reported) {
        reported = true;
        readTimer = setTimeout(() => callbacks.current.onRead?.(), Math.max(0, MIN_READ_MS - (Date.now() - openedAt)));
      }
      // Mục đang đọc = mục cuối cùng đã đi qua 1/3 trên màn hình; tới đáy thì là mục cuối
      let idx = 0;
      toc.forEach((item, i) => { if (item.el.getBoundingClientRect().top - view.top < view.height / 3) idx = i; });
      setActiveIdx(ratio >= 0.99 && distance > 0 ? toc.length - 1 : idx);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const resize = new ResizeObserver(onScroll);
    resize.observe(prose);
    resize.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      resize.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(readTimer);
    };
  }, [toc, scrollRef]);

  const jumpTo = useCallback((item) => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    item.el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    item.el.setAttribute('tabindex', '-1');
    item.el.focus({ preventScroll: true });
  }, []);

  return (
    <article aria-labelledby="lesson-title" className="[container-type:inline-size]">
      <header className="relative overflow-hidden text-white" style={{ backgroundColor: swatch.bg }}>
        <span aria-hidden="true" style={{ color: swatch.ink, fontSize: glyphSize }}
          className={cn('pointer-events-none absolute right-[4%] select-none font-mono font-semibold leading-none opacity-[0.22] [font-variant-ligatures:none]',
            isBrackets ? 'top-1/2 -translate-y-[54%] tracking-[0.08em]' : '-bottom-[0.26em] tracking-[-0.03em]')}>
          {glyph}
        </span>
        <div className="lesson-grid relative py-9 sm:py-12">
          <p aria-hidden="true" style={{ color: swatch.ink }}
            className="hidden font-mono text-[44px] font-medium leading-[1.1] tabular-nums [@container_(min-width:860px)]:block">
            {String(position).padStart(2, '0')}
          </p>
          <div className="min-w-0 max-w-[720px]">
            <h1 id="lesson-title" className="font-display text-[clamp(26px,5cqw,40px)] font-semibold leading-[1.12] tracking-[-0.024em] text-balance">
              {lesson.title}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-white/80">
              {sectionTitle && <span>{sectionTitle}</span>}
              <span className="tabular-nums [@container_(min-width:860px)]:sr-only">Bài {position} trên {total}</span>
              <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" aria-hidden="true" /> Đọc khoảng {minutes} phút</span>
            </div>
            {lesson.hasAttachment && (
              <button type="button" onClick={onDownload}
                className="mt-5 inline-flex max-w-full items-center gap-2 rounded-md border border-white/25 px-3 py-2 text-[13px] font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-white">
                <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{lesson.attachmentName || 'Tài liệu đính kèm'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="lesson-grid py-9 sm:py-12">
        <nav aria-label="Mục lục tài liệu" className="hidden [@container_(min-width:860px)]:block">
          {toc.length > 1 && (
            <ol className="sticky top-8 border-l border-edge">
              {toc.map((item, i) => (
                <li key={item.id}>
                  <button type="button" onClick={() => jumpTo(item)} aria-current={i === activeIdx ? 'location' : undefined}
                    className={cn(
                      'relative block w-full py-1.5 pr-2 text-left text-[13px] leading-snug transition-colors',
                      item.level === 3 ? 'pl-7' : 'pl-4',
                      i === activeIdx ? 'font-semibold text-ink' : 'text-ink-3 hover:text-ink',
                      // vạch của mục lục tô tới chỗ đang đọc
                      'before:absolute before:-left-px before:top-0 before:h-full before:w-0.5 before:transition-colors',
                      i <= activeIdx ? 'before:bg-accent' : 'before:bg-transparent',
                    )}>
                    {item.label}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </nav>
        <div className="min-w-0 max-w-[720px]">
          {toc.length > 4 && (
            <details className="group mb-8 rounded-lg border border-edge bg-bg-1 [@container_(min-width:860px)]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[14px] font-medium text-ink">
                Trong bài này
                <ArrowDown className="h-4 w-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ol className="border-t border-line py-2">
                {toc.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => jumpTo(item)}
                      className={cn('block w-full py-2 pr-4 text-left text-[14px] text-ink-2', item.level === 3 ? 'pl-8' : 'pl-4')}>
                      {item.label}
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          )}
          <div ref={proseRef}>
            <LessonProse content={lesson.content} points={points} onTogglePoint={onTogglePoint} />
          </div>
          {children}
        </div>
      </div>
    </article>
  );
}
