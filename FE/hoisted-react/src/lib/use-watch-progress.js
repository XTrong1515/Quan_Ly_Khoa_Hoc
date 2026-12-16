import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/*
 * Ghi phần video đã xem thật. Trình duyệt tự biết đoạn nào đã phát (video.played, không gồm đoạn tua qua);
 * hook gom lại và báo máy chủ mỗi 10 giây, lúc tạm dừng, hết video, rời trang. Máy chủ mới là nơi quyết định
 * đã đủ % chưa — đoạn nào nó chưa nhận thì lần sau gửi lại. Kết quả nằm trong cache ['lesson', id].progress.watch.
 */

const REPORT_MS = 10_000;

export function mergeRanges(ranges) {
  const out = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const secondsOf = (ranges) => ranges.reduce((sum, [a, b]) => sum + b - a, 0);
const covered = ([a, b], ranges) => ranges.some(([x, y]) => x <= a && b <= y);

/** Đoạn bị bỏ qua đầu tiên: khoảng trống nằm TRƯỚC chỗ đã xem xa nhất. null = chưa tua qua đoạn nào. */
export function firstGap(ranges) {
  let at = 0;
  for (const [a, b] of ranges) {
    if (a - at >= 2) return [at, a];
    at = Math.max(at, b);
  }
  return null;
}

/** enabled=false: giảng viên / admin xem thử → không ghi gì. */
export function useWatchProgress(lessonId, enabled) {
  const queryClient = useQueryClient();
  const session = useRef(null);

  const report = useCallback(async (s, { anchor = false } = {}) => {
    if (!s?.enabled) return null;
    while (s.sending) await s.sending;
    const { ranges: known = [], videoSeconds = 0 } = queryClient.getQueryData(['lesson', s.lessonId])?.progress?.watch ?? {};
    const pending = s.ranges
      .map(([a, b]) => [a, Math.min(b, videoSeconds)])
      .filter((r) => r[1] > r[0] && !covered(r, known));
    if (!anchor && !pending.length && s.sentPosition === s.position) return null;
    const position = s.position;
    s.sending = api.put(`/api/lesson-progress/${s.lessonId}`, { lastWatchedSeconds: position, watched: pending })
      .then(({ data }) => {
        s.sentPosition = position;
        queryClient.setQueryData(['lesson', s.lessonId], (old) => old && { ...old, progress: { ...old.progress, watch: data.watch } });
        return data.watch;
      })
      .catch(() => null) // mất mạng: giữ nguyên, lần sau gửi lại
      .finally(() => { s.sending = null; });
    return s.sending;
  }, [queryClient]);

  useEffect(() => {
    const s = { lessonId, enabled: false, ranges: [], position: 0, sentPosition: 0, sending: null, urgentAt: 0 };
    session.current = s;
    const id = setInterval(() => report(s), REPORT_MS);
    const onHide = () => { if (document.visibilityState === 'hidden') report(s); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onHide);
      report(s);
    };
  }, [lessonId, report]);
  useEffect(() => { if (session.current) session.current.enabled = enabled; }, [enabled, lessonId]);

  /** onProgress của trình phát. */
  const track = useCallback(({ playedSeconds, played }) => {
    const s = session.current;
    if (!s) return;
    s.position = Math.floor(playedSeconds);
    const now = [];
    for (let i = 0; i < (played?.length ?? 0); i += 1) {
      // Nới 1/4 giây: trình duyệt ghi mốc lẻ (0,02 → 9,98), không để hụt giây ở hai đầu
      const a = Math.ceil(played.start(i) - 0.25);
      const b = Math.floor(played.end(i) + 0.25);
      if (b > a) now.push([Math.max(0, a), b]);
    }
    s.ranges = mergeRanges([...s.ranges, ...now]);
    // Vừa đủ mức tối thiểu → báo ngay để nút hoàn thành mở ra, không bắt chờ tới nhịp 10 giây
    const watch = queryClient.getQueryData(['lesson', s.lessonId])?.progress?.watch;
    if (watch?.required && !watch.met && Date.now() - s.urgentAt > 3000
      && secondsOf(mergeRanges([...watch.ranges, ...s.ranges])) >= Math.ceil((watch.videoSeconds * watch.requiredPercent) / 100)) {
      s.urgentAt = Date.now();
      report(s);
    }
  }, [queryClient, report]);

  /** Báo ngay. anchor: báo cả khi chưa có gì mới (lúc bấm phát — máy chủ bắt đầu tính giờ từ đây). */
  const flush = useCallback((options) => {
    if (options?.position !== undefined && session.current) session.current.position = options.position;
    return report(session.current, options);
  }, [report]);

  return { track, flush };
}
