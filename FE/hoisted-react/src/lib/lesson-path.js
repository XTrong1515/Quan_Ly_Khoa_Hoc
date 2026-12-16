import { useCallback, useEffect, useMemo, useState } from 'react';

/*
 * Lộ trình trong một bài học: Video → Tài liệu → Bài tập → Quiz.
 * - Video (xem tối thiểu, use-watch-progress.js) / bài tập / quiz là phần BẮT BUỘC, trạng thái lấy từ máy chủ.
 * - Tài liệu không bắt buộc; "đã đọc" chỉ là ghi nhớ trên máy này để nhắc người học phần còn bỏ dở,
 *   không ảnh hưởng tiến độ khóa học (máy chủ không lưu và không dựa vào nó). "Đã xem video" trên máy
 *   chỉ dùng khi máy chủ không đòi mức xem tối thiểu.
 */

const marksKey = (userId, lessonId) => `hoisted.lesson.${userId ?? 'anon'}.${lessonId}`;
const EMPTY = { video: false, doc: false, points: [] };

function readMarks(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    return { video: !!saved?.video, doc: !!saved?.doc, points: Array.isArray(saved?.points) ? saved.points : [] };
  } catch { return EMPTY; }
}

/** Ghi nhớ trên máy: đã xem video, đã đọc tài liệu, ý chính đã nắm. enabled=false (giảng viên xem thử) → không lưu. */
export function useLessonMarks(userId, lessonId, enabled = true) {
  const key = marksKey(userId, lessonId);
  const [store, setStore] = useState(() => ({ key, marks: readMarks(key) }));
  // Đổi bài: đọc ngay trong lượt render này, không chờ effect (nếu không bài mới nhận nhầm dấu của bài cũ)
  const marks = useMemo(() => (store.key === key ? store.marks : readMarks(key)), [store, key]);

  const update = useCallback((patch) => {
    setStore((prev) => {
      const base = prev.key === key ? prev.marks : readMarks(key);
      const next = { ...base, ...(typeof patch === 'function' ? patch(base) : patch) };
      if (enabled) { try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* bộ nhớ đầy / bị chặn */ } }
      return { key, marks: next };
    });
  }, [key, enabled]);

  return [marks, update];
}

/**
 * Bài chưa học nằm TRƯỚC chỗ người học đã tới (bài đang mở hoặc bài hoàn thành xa nhất) → bị bỏ qua.
 * Bài phía sau chưa tính là thiếu: chỉ là chưa tới lượt.
 */
export function findSkipped(lessons, currentIdx) {
  const lastDone = lessons.reduce((acc, l, i) => (l.isCompleted ? i : acc), -1);
  const reached = Math.max(currentIdx, lastDone);
  return lessons.filter((l, i) => !l.isCompleted && i < reached && i !== currentIdx);
}

const listLabels = (steps) => steps.map((s) => s.label.toLowerCase()).join(', ');

/**
 * Việc tiếp theo DUY NHẤT mà thanh dưới đề nghị. steps: [{ id, label, done, required, go, verb }].
 * kind: 'step' (sang phần khác của bài) | 'complete' (đánh dấu xong) | 'lesson' (sang bài khác)
 *     | 'finished' (hết khóa) | 'wait' (phải làm xong phần đang mở, không có nút).
 * Không bao giờ đề nghị một bài đã học xong: bài bị bỏ qua phía trước được ưu tiên hơn bài kế tiếp.
 */
export function nextAction({ steps, currentId, isCompleted, isStaff, lessons, currentIdx }) {
  const at = steps.findIndex((s) => s.id === currentId);
  const current = steps[at];

  if (isStaff) {
    const following = steps[at + 1];
    const hint = 'Bạn đang xem với quyền người soạn, tiến độ không được ghi.';
    if (following) return { kind: 'step', step: following, label: following.go, hint };
    if (lessons[currentIdx + 1]) return { kind: 'lesson', lesson: lessons[currentIdx + 1], label: 'Bài tiếp theo', hint };
    return { kind: 'wait', hint };
  }

  const open = (l, i) => !l.isCompleted && i !== currentIdx;
  const behind = lessons.filter((l, i) => open(l, i) && i < currentIdx);
  const ahead = lessons.find((l, i) => open(l, i) && i > currentIdx) ?? null;

  // Bài đã hoàn thành: video / tài liệu chưa mở chỉ là gợi ý, không còn là việc phải làm
  const pending = steps.filter((s) => !s.done && (s.required || !isCompleted));
  const later = pending.find((s) => steps.indexOf(s) > at);
  const others = pending.filter((s) => s !== current);
  if (later) {
    return {
      kind: 'step', step: later, label: later.go,
      hint: others.length > 1 ? `Bài này còn ${others.length} phần: ${listLabels(others)}` : `Bài này còn phần ${listLabels(others)}`,
    };
  }
  const requiredEarlier = others.find((s) => s.required);
  if (requiredEarlier) {
    return { kind: 'step', step: requiredEarlier, label: requiredEarlier.go, hint: `Còn ${requiredEarlier.label.toLowerCase()} bắt buộc chưa xong` };
  }
  // Phần chưa xem gần nhất: tài liệu trước, rồi tới video
  const unseen = others.at(-1);
  if (current?.required && !current.done) {
    return {
      kind: 'wait',
      hint: unseen ? `${current.waitHint} Bạn chưa ${unseen.verb}.` : current.waitHint,
      side: unseen ? { step: unseen, label: unseen.go } : null,
    };
  }

  if (!isCompleted) {
    return {
      kind: 'complete', lesson: ahead,
      label: ahead ? 'Hoàn thành, sang bài tiếp' : 'Hoàn thành bài học',
      hint: unseen ? `Bạn chưa ${unseen.verb}` : 'Đã đủ các phần của bài này',
      side: unseen ? { step: unseen, label: unseen.go } : null,
    };
  }

  if (behind.length) {
    return {
      kind: 'lesson', lesson: behind[0], label: 'Học bài bị bỏ qua', tone: 'warn',
      hint: `Còn ${behind.length} bài phía trước chưa học: “${behind[0].title}”`,
      side: ahead ? { lesson: ahead, label: 'Sang bài tiếp theo' } : null,
    };
  }
  if (ahead) {
    const extra = steps.filter((s) => !s.done && s !== current);
    return {
      kind: 'lesson', lesson: ahead, label: 'Bài tiếp theo', tone: 'done',
      hint: `Bài này đã hoàn thành. Tiếp theo: “${ahead.title}”`,
      side: extra.length ? { step: extra.at(-1), label: extra.at(-1).go } : null,
    };
  }
  return { kind: 'finished', label: 'Về khóa học của tôi', hint: 'Bạn đã học hết khóa này', tone: 'done' };
}

/** true khi màn hình rộng từ min px trở lên; tự cập nhật khi đổi cỡ. */
export function useMinWidth(min) {
  const query = `(min-width: ${min}px)`;
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}
