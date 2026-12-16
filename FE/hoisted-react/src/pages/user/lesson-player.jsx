import { useState, useRef, useEffect, useId, useMemo, useCallback, lazy, Suspense } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ArrowRight, Check, Paperclip, Send, Edit2, Trash2, CornerDownRight,
  PanelRightClose, PanelRightOpen, Heart, AlertTriangle, X, Maximize2, Minimize2, RefreshCw, FileText,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { RichContent } from '@/components/rich-content.jsx';
import { HlsPlayer, Mp4Player } from '@/components/video/hls-player.jsx';
import { LessonAssistant } from '@/components/ai/lesson-assistant.jsx';
import { LessonCurriculum } from '@/components/lesson/lesson-curriculum.jsx';
import { LessonDocument } from '@/components/lesson/lesson-document.jsx';
import { WatchMeter } from '@/components/lesson/watch-meter.jsx';
import { useWatchProgress } from '@/lib/use-watch-progress.js';
import { LessonNextBar } from '@/components/lesson/lesson-next-bar.jsx';
import { LessonSteps } from '@/components/lesson/lesson-steps.jsx';
import { VideoProcessing } from '@/components/video/video-processing.jsx';
import { Seo } from '@/components/seo.jsx';
import { api, apiMessage, BASE_URL } from '@/lib/api';
import { findSkipped, nextAction, useLessonMarks, useMinWidth } from '@/lib/lesson-path';
import { readingMinutes } from '@/lib/lesson-text';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';
import { useWishlistIds, useWishlistToggle } from '@/hooks/useWishlist';

const DESKTOP_MIN_WIDTH = 1024;
// Chiều cao ngoài video: thanh trên + thanh việc tiếp theo + tên bài → video không chiếm trọn màn hình,
// người học luôn thấy tên bài và lối sang tài liệu bên dưới
const BELOW_VIDEO_PX = 334;

// Khung làm bài tập (kèm editor) chỉ tải khi bài học có bài tập
const ExerciseWorkspace = lazy(() =>
  import('@/components/exercise/exercise-workspace.jsx').then((m) => ({ default: m.ExerciseWorkspace })));

/* ── Watermark động trên video ────────────────────────────────── */
/*
 * Trình duyệt không chặn được chụp / quay màn hình → watermark để răn đe & truy vết: ảnh / video bị phát tán
 * mang ID người xem + thời điểm, admin đối chiếu với nhật ký xem video (video_access_logs).
 * - 2 nhãn "#ID · email đã che · giờ", nhảy tới vị trí ngẫu nhiên mỗi 6–9 s → khó cắt / che hết.
 * - Lớp lặp "#ID" rất mờ phủ cả khung → cắt góc nào cũng còn ID.
 * - Email chỉ hiện 2 ký tự đầu: lộ ảnh thì không lộ email đầy đủ của học viên, admin tra theo ID.
 */
function maskEmail(email) {
  const [name, domain] = String(email ?? '').split('@');
  return domain ? `${name.slice(0, 2)}•••@${domain}` : '';
}
const randomSpot = () => ({ top: `${6 + Math.random() * 74}%`, left: `${3 + Math.random() * 62}%` });
const pad2 = (n) => String(n).padStart(2, '0');
const clockLabel = () => {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())} ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
};

function VideoWatermark({ userId, email }) {
  const [spots, setSpots] = useState(() => [randomSpot(), randomSpot()]);
  const [clock, setClock] = useState(clockLabel);
  useEffect(() => {
    let timer;
    const hop = () => {
      setSpots([randomSpot(), randomSpot()]);
      setClock(clockLabel());
      timer = setTimeout(hop, 6_000 + Math.random() * 3_000);
    };
    timer = setTimeout(hop, 6_000 + Math.random() * 3_000);
    return () => clearTimeout(timer);
  }, []);
  const tile = useMemo(() => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='150'>`
      + `<text x='40' y='85' transform='rotate(-22 120 75)' font-family='monospace' font-size='15' font-weight='700' `
      + `fill='rgba(255,255,255,0.07)' stroke='rgba(0,0,0,0.05)' stroke-width='0.6'>#${userId} · LearningJS</text></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [userId]);

  if (!userId) return null;
  const label = `#${userId} · ${maskEmail(email)} · ${clock}`;
  return (
    <div className="absolute inset-0 pointer-events-none select-none z-[5] overflow-hidden" aria-hidden="true"
      style={{ backgroundImage: tile }}>
      {spots.map((spot, i) => (
        <span key={i}
          className="absolute font-mono text-[12px] sm:text-[13px] font-semibold text-white/35 whitespace-nowrap [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]"
          style={spot}>
          {label}
        </span>
      ))}
    </div>
  );
}

/**
 * Toàn màn hình cho KHUNG video (gồm cả watermark), không phải riêng thẻ <video>.
 * Nút fullscreen gốc đã ẩn (Chromium); trình duyệt không hỗ trợ ẩn (Firefox) hoặc nhấp đúp vẫn phóng riêng
 * <video> → bắt sự kiện, thoát ra rồi phóng to lại cả khung.
 */
function useFrameFullscreen(frameRef) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => {
      const el = document.fullscreenElement;
      const frame = frameRef.current;
      setIsFullscreen(!!frame && el === frame);
      if (frame && el && el !== frame && frame.contains(el)) {
        document.exitFullscreen()
          .then(() => frame.requestFullscreen())
          .catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [frameRef]);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else frameRef.current?.requestFullscreen().catch(() => toast.error('Trình duyệt không cho phép xem toàn màn hình.'));
  }, [frameRef]);
  return { isFullscreen, toggle };
}

/* ── Reusable warning modal ───────────────────────────────────── */
function WarningModal({ icon: Icon = AlertTriangle, title, children, onClose, actions }) {
  const titleId = useId();
  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="max-w-[400px] rounded-2xl p-6">
      <div className="flex items-start gap-4 mb-4">
        <div className="w-10 h-10 rounded-lg bg-accent/10 text-accent grid place-items-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div className="flex-1 pt-0.5">
          <h2 id={titleId} className="font-display font-semibold text-[15px] text-ink">{title}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Đóng" className="text-ink-3 hover:text-ink transition-colors mt-0.5">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mb-5">{children}</div>

      <div className="flex gap-2 justify-end">
        {actions}
      </div>
    </Dialog>
  );
}

export default function LessonPlayerPage() {
  const { courseId, lessonId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const playerRef = useRef(null);
  const videoFrameRef = useRef(null); // khung video + watermark — đơn vị được phóng toàn màn hình
  const frameFullscreen = useFrameFullscreen(videoFrameRef);
  const mainRef = useRef(null);  // cột nội dung cuộn được
  const nextBarRef = useRef(null); // nhận biến CSS --read (tiến độ đọc) mà không render lại trang
  const lessonIdRef = useRef(lessonId);
  lessonIdRef.current = lessonId;
  const secondsRef = useRef(0);   // current playback position for auto-save
  const resumeAtRef = useRef(null); // vị trí phát tiếp sau khi xin lại link video hết hạn
  const lastRefreshRef = useRef(0);
  const didSeekRef = useRef(false);
  const [hlsUnsupported, setHlsUnsupported] = useState(false); // không có MSE → phát MP4 dự phòng
  // HLS lỗi hẳn (máy chủ video / storage không phản hồi) → báo ngay trong khung video, có nút thử lại
  const [hlsFailedFor, setHlsFailedFor] = useState(null);
  const [hlsAttempt, setHlsAttempt] = useState(0);
  // Trên điện thoại danh sách bài học là lớp phủ → mặc định đóng để không che nội dung
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= DESKTOP_MIN_WIDTH);
  const sidebarToggleRef = useRef(null);
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const [blockedBy, setBlockedBy] = useState(null); // 'quiz' | 'video' — hộp thoại vì sao chưa sang bài được
  const [assistantOpen, setAssistantOpen] = useState(false);
  const isDesktop = useMinWidth(DESKTOP_MIN_WIDTH);
  // Màn hình rộng: mở trợ lý AI thì nhường chỗ của danh sách bài cho khung chat, không đè lên nội dung
  const sidebarShown = sidebarOpen && !(assistantOpen && isDesktop);
  const resizeDrag = useRef({ active: false, startX: 0, startW: 0 });

  function onResizeDown(e) {
    resizeDrag.current = { active: true, startX: e.clientX, startW: sidebarWidth };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onResizeMove(e) {
    if (!resizeDrag.current.active) return;
    const delta = resizeDrag.current.startX - e.clientX;
    setSidebarWidth(Math.max(220, Math.min(480, resizeDrag.current.startW + delta)));
  }
  function onResizeUp() { resizeDrag.current.active = false; }

  const numericCourseId = parseInt(courseId, 10);
  const { data: wishlistIds = [] } = useWishlistIds();
  const wishlistToggle = useWishlistToggle();
  const isWishlisted = wishlistIds.includes(numericCourseId);

  const { data, isLoading, isError, error, refetch: refetchLesson } = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: () => api.get(`/api/lessons/${lessonId}`).then(r => r.data),
    staleTime: 0,
    // Mỗi lần tải lại là 1 presigned URL mới → trình phát nạp lại video. Không refetch khi quay lại tab;
    // link hết hạn đã có handleVideoError (MP4) / HlsPlayer tự xử lý
    refetchOnWindowFocus: false,
    // 403 (chưa đăng ký) / 404 (bài đã bị gỡ hoặc ẩn) thử lại cũng vậy → báo ngay, không treo khung tải ~3 s
    retry: (failCount, err) => ![403, 404].includes(err?.response?.status) && failCount < 2,
  });

  // Cùng query key với ExerciseWorkspace → dùng chung cache
  const { data: exerciseData, isFetched: exerciseFetched, failureCount: exerciseFailures } = useQuery({
    queryKey: ['lesson-exercise', String(lessonId)],
    queryFn: () => api.get(`/api/lessons/${lessonId}/exercise`).then(r => r.data),
    enabled: !isLoading && !isError,
  });
  const hasExercise = !!exerciseData?.exercise;
  const { data: quizData, refetch: refetchQuiz, isFetched: quizFetched, failureCount: quizFailures } = useQuery({
    queryKey: ['lesson-quiz', lessonId],
    queryFn: () => api.get(`/api/lessons/${lessonId}/quiz`).then(r => r.data),
    enabled: !isLoading && !isError,
    staleTime: 0,
  });

  // Bài có quiz / bài tập: đạt mới tính hoàn thành (BE trả 409 nếu bấm thẳng)
  const hasQuiz = !!quizData?.quiz?.questions?.length;
  const quizUnpassed = hasQuiz && !quizData.quiz.latestAttempt?.passed;
  const exerciseUnsolved = !!(exerciseData?.exercise && !exerciseData.exercise.solved);
  const isStaffView = !!data?.staffView;
  // Giảng viên / admin xem thử không có lượt làm quiz nên không bị chặn chuyển bài
  const quizLocked = quizUnpassed && !isStaffView;

  const isCompleted = !!data?.progress?.isCompleted;
  const [marks, updateMarks] = useLessonMarks(user?.id, lessonId, !isStaffView);

  // Xem tối thiểu: máy chủ tính từ các đoạn đã phát thật. Bài đã hoàn thành từ trước thì không đòi xem lại.
  const watch = isStaffView ? null : data?.progress?.watch ?? null;
  const videoRequired = !!watch?.required && !isCompleted;
  const videoDone = watch?.required ? watch.met || (isCompleted && marks.video) : marks.video;
  // Trình duyệt / máy chủ không phát được video thì không giữ chân người học ở bài này
  const videoLocked = videoRequired && !videoDone && !hlsUnsupported && hlsFailedFor !== lessonId;
  const { track: trackWatch, flush: flushWatch } = useWatchProgress(lessonId, !!data?.enrollmentId);

  // Lộ trình của bài, theo thứ tự nên học. Tài liệu là một phần riêng (trước đây nằm khuất dưới video nên dễ bỏ sót).
  // Video / tài liệu chỉ được tick khi đã thật sự xem / đọc, kể cả khi bài đã hoàn thành nhờ qua quiz.
  const steps = [
    !!data?.lesson?.hasVideo && {
      id: 'video', label: 'Video', go: 'Xem video', verb: 'xem hết video', done: videoDone, required: videoRequired,
      waitHint: `Xem ít nhất ${watch?.requiredPercent}% video để hoàn thành bài (đã xem ${watch?.percent}%).`,
    },
    !!data?.lesson?.content?.trim() && { id: 'doc', label: 'Tài liệu', go: 'Đọc tài liệu', verb: 'đọc hết tài liệu', done: marks.doc },
    hasExercise && {
      id: 'exercise', label: 'Bài tập', go: 'Làm bài tập', required: true, done: !exerciseUnsolved,
      waitHint: 'Nộp bài đúng hết test để hoàn thành bài học.',
    },
    hasQuiz && {
      id: 'quiz', label: 'Quiz', go: 'Làm quiz', required: true, done: !quizUnpassed,
      waitHint: `Đạt ${quizData.quiz.passScore}% quiz để mở bài tiếp theo.`,
    },
  ].filter(Boolean);
  // Chưa biết bài có bài tập / quiz hay không thì chưa kết luận "đã đủ"
  const gatesKnown = (exerciseFetched || exerciseFailures > 0) && (quizFetched || quizFailures > 0);

  // Phần đang mở: người học tự chọn, nếu chưa thì mở phần ĐẦU TIÊN còn dở. Đã mở rồi thì giữ nguyên —
  // đọc xong tài liệu không tự nhảy sang quiz giữa chừng.
  const [opened, setOpened] = useState({ lessonId, id: null });
  const setView = useCallback((id) => setOpened({ lessonId, id }), [lessonId]);
  const pickedId = opened.lessonId === lessonId && steps.some((s) => s.id === opened.id) ? opened.id : null;
  const firstPending = isStaffView ? null : steps.find((s) => !s.done && (s.required || !isCompleted));
  const suggestedId = (firstPending ?? (isStaffView || isCompleted || gatesKnown ? steps[0] : null))?.id ?? null;
  const mainView = pickedId ?? suggestedId;
  useEffect(() => { if (!pickedId && suggestedId) setView(suggestedId); }, [pickedId, suggestedId, setView]);

  // Quiz đã mở thì giữ nguyên trong trang (chỉ ẩn): quay lại đọc tài liệu giữa chừng không mất câu đã chọn
  const [quizMountedFor, setQuizMountedFor] = useState(null);
  useEffect(() => { if (mainView === 'quiz') setQuizMountedFor(lessonId); }, [mainView, lessonId]);

  // Đổi bài / đổi phần → về đầu cột nội dung
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [lessonId, mainView]);

  // Rời video sang phần khác thì trình phát bị gỡ → nhớ chỗ đang xem để quay lại phát tiếp
  const lastViewRef = useRef(null);
  useEffect(() => {
    if (lastViewRef.current === 'video' && mainView !== 'video' && secondsRef.current > 0) resumeAtRef.current = secondsRef.current;
    lastViewRef.current = mainView;
  }, [mainView]);

  // Redirect to course detail when user is not enrolled
  useEffect(() => {
    if (!isError) return;
    if (error?.response?.status === 403) {
      const courseSlug = error.response?.data?.courseSlug;
      toast.error('Bạn cần mua hoặc đăng ký khóa học này để vào học.');
      navigate(courseSlug ? `/courses/${courseSlug}` : '/courses', { replace: true });
    }
  }, [isError, error, navigate]);

  useEffect(() => {
    didSeekRef.current = false;
    secondsRef.current = 0;
    resumeAtRef.current = null;
  }, [lessonId]);

  /* ── Mark complete mutation ── */
  const completeMutation = useMutation({
    mutationFn: () => api.post(`/api/lesson-progress/${lessonId}/complete`),
    onSuccess: (_res, next) => {
      toast.success('Đã hoàn thành bài học');
      queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
      queryClient.invalidateQueries({ queryKey: ['enrollments'] });
      if (next) navigate(`/learn/${courseId}/${next}`);
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được trạng thái hoàn thành. Thử lại sau giây lát.')),
  });

  /* ── Download attachment ── */
  const handleDownload = async () => {
    const tabRef = window.open('', '_blank'); // mở ngay trong click → không bị chặn popup
    try {
      const { data: d } = await api.get(`/api/lessons/${lessonId}/attachment`);
      // Tab trống mở bằng window.open('') cùng origin với app: chỉ cho điều hướng tới http(s),
      // nếu không một link `javascript:` sẽ chạy với quyền của app (đọc được token).
      const url = new URL(d.url, window.location.href);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('unsafe attachment url');
      if (tabRef) { tabRef.opener = null; tabRef.location.href = url.href; } else window.location.assign(url.href);
    } catch (err) {
      tabRef?.close();
      toast.error(apiMessage(err, 'Không mở được tài liệu. Thử lại sau giây lát.'));
    }
  };

  /* ── Flat lesson list for prev/next ── */
  const allLessons = data?.sections?.flatMap(s => s.lessons) ?? [];
  const currentIdx = allLessons.findIndex(l => l.id === parseInt(lessonId, 10));
  const prevLesson = currentIdx > 0 ? allLessons[currentIdx - 1] : null;
  const nextLesson = currentIdx < allLessons.length - 1 ? allLessons[currentIdx + 1] : null;
  const skipped = isStaffView ? [] : findSkipped(allLessons, currentIdx);

  const handleReady = () => {
    if (resumeAtRef.current !== null) {
      playerRef.current?.seekTo(resumeAtRef.current, 'seconds');
      resumeAtRef.current = null;
      didSeekRef.current = true;
      return;
    }
    if (!didSeekRef.current && !videoDone && data?.progress?.lastWatchedSeconds > 5) {
      playerRef.current?.seekTo(data.progress.lastWatchedSeconds, 'seconds');
      didSeekRef.current = true;
    }
  };

  // Link presigned hết hạn → lỗi khi tải tiếp → xin link mới và phát tiếp tại chỗ cũ (tối đa 1 lần / 10s)
  const handleVideoError = () => {
    if (data?.lesson?.videoSource !== 'storage') return;
    if (Date.now() - lastRefreshRef.current < 10_000) {
      toast.error('Video bị gián đoạn. Tải lại trang để phát tiếp gần chỗ bạn đang xem.');
      return;
    }
    lastRefreshRef.current = Date.now();
    resumeAtRef.current = secondsRef.current;
    refetchLesson();
  };

  // Xem hết video KHÔNG còn tự tính hoàn thành khi bài còn tài liệu / bài tập / quiz — đó là lý do người học bỏ sót.
  // Thanh dưới chuyển nút sang phần kế tiếp. Bài chỉ có video thì vẫn tự hoàn thành.
  // Tua tới cuối cũng là "hết video" → phải đủ mức xem tối thiểu mới được tính.
  const handleEnded = async () => {
    secondsRef.current = 0; // mở lại thì xem từ đầu, không nhảy tới giây cuối
    const latest = await flushWatch({ position: 0 });
    if (lessonIdRef.current !== lessonId) return; // đã sang bài khác trong lúc chờ
    if (videoRequired && !(latest?.met ?? videoDone)) return;
    updateMarks({ video: true });
    if (steps.length === 1 && gatesKnown && data?.enrollmentId && !isCompleted) completeMutation.mutate(null);
  };
  const handleProgress = (state) => { secondsRef.current = state.playedSeconds; trackWatch(state); };
  const handlePlay = (e) => flushWatch({ anchor: true, position: Math.floor(e.currentTarget.currentTime) });
  const handlePause = () => flushWatch();
  const handleSeekTo = (seconds) => {
    playerRef.current?.seekTo(seconds, 'seconds');
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Điện thoại / tablet: danh sách bài là lớp phủ → Esc đóng và trả focus về nút mở
  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || window.innerWidth >= DESKTOP_MIN_WIDTH) return;
      setSidebarOpen(false);
      sidebarToggleRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  const handleSelectLesson = (id) => {
    const target = allLessons.findIndex(l => l.id === id);
    const lock = quizLocked ? 'quiz' : videoLocked ? 'video' : null;
    if (lock && target > currentIdx && !allLessons[target]?.isCompleted) {
      setBlockedBy(lock);
      return;
    }
    navigate(`/learn/${courseId}/${id}`);
    if (window.innerWidth < DESKTOP_MIN_WIDTH) setSidebarOpen(false);
  };

  const goNext = () => {
    if (nextLesson) handleSelectLesson(nextLesson.id);
  };

  const handleReadProgress = useCallback((ratio) => { nextBarRef.current?.style.setProperty('--read', String(ratio)); }, []);
  const handleRead = useCallback(() => updateMarks({ doc: true }), [updateMarks]);
  const handleTogglePoint = useCallback((text, on) => updateMarks((m) => ({
    points: on ? [...new Set([...m.points, text])] : m.points.filter((p) => p !== text),
  })), [updateMarks]);

  const handleQuizPassed = () => {
    refetchQuiz();
    queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
    queryClient.invalidateQueries({ queryKey: ['enrollments'] });
  };

  /* ── Loading / error ── */
  if (isLoading) return <PlayerSkeleton />;
  if (isError) {
    return (
      <div className="h-screen flex items-center justify-center bg-bg">
        <div className="text-center px-5">
          <p className="font-display font-semibold text-[17px] text-ink mb-1.5">Không tải được bài học</p>
          <p className="text-sm text-ink-2 mb-5">
            {error?.response?.status === 404
              ? 'Bài học này không còn tồn tại hoặc đã được giảng viên gỡ.'
              : 'Có thể do mất kết nối hoặc máy chủ đang bận.'}
          </p>
          <div className="flex flex-wrap gap-2 justify-center">
            {error?.response?.status !== 404 && <Button onClick={() => refetchLesson()}>Thử lại</Button>}
            <Link to="/me"><Button variant="ghost">← Về Khóa học của tôi</Button></Link>
          </div>
        </div>
      </div>
    );
  }

  const { lesson, sections } = data;
  const currentLessonId = parseInt(lessonId, 10);
  const currentSection = sections.find(s => s.lessons.some(l => l.id === currentLessonId));
  const currentStep = steps.find(s => s.id === mainView);
  const action = gatesKnown
    ? nextAction({ steps, currentId: mainView, isCompleted, isStaff: isStaffView, lessons: allLessons, currentIdx })
    : { kind: 'wait', hint: '' };

  const handlePrimary = () => {
    if (action.kind === 'step') setView(action.step.id);
    else if (action.kind === 'complete') completeMutation.mutate(action.lesson?.id ?? null);
    else if (action.kind === 'lesson') handleSelectLesson(action.lesson.id);
    else if (action.kind === 'finished') navigate('/me');
  };
  const handleSide = (side) => (side.step ? setView(side.step.id) : handleSelectLesson(side.lesson.id));

  return (
    <div className="h-screen flex flex-col bg-bg overflow-hidden">
      <Seo title={`${lesson.title} — ${lesson.courseTitle} · LearningJS`} />
      {/* ── Top bar ── */}
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-edge bg-bg-1 px-3 sm:px-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex h-14 min-w-0 items-center">
          <Link to={`/courses/${lesson.courseSlug}`} aria-label={`Về trang khóa học ${lesson.courseTitle}`}
            className="group -ml-1 flex min-w-0 items-center gap-1.5 rounded-md py-1 pr-2">
            <ChevronLeft className="h-4 w-4 shrink-0 text-ink-3 group-hover:text-ink" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block truncate text-[12px] leading-tight text-ink-3 group-hover:text-ink">{lesson.courseTitle}</span>
              <span className="mt-0.5 block truncate text-[14px] font-semibold leading-tight text-ink">{lesson.title}</span>
            </span>
          </Link>
        </div>

        <LessonSteps steps={steps} currentId={mainView} onSelect={setView}
          className="max-lg:order-last max-lg:col-span-2 max-lg:-mx-3 max-lg:border-t max-lg:border-line max-lg:py-1 sm:max-lg:-mx-4" />

        <div className="flex items-center gap-1 justify-self-end lg:col-start-3">
          <LessonAssistant lessonId={currentLessonId} lessonTitle={lesson.title} open={assistantOpen} onOpenChange={setAssistantOpen} />

          {/* Wishlist toggle */}
          <button
            type="button"
            onClick={() => wishlistToggle.mutate({ courseId: numericCourseId, isWishlisted })}
            disabled={wishlistToggle.isPending}
            title={isWishlisted ? 'Xóa khỏi yêu thích' : 'Thêm vào yêu thích'}
            aria-label={isWishlisted ? 'Xóa khỏi yêu thích' : 'Thêm vào yêu thích'}
            className={cn(
              'hidden sm:grid w-8 h-8 rounded-md border place-items-center transition-colors ml-1',
              isWishlisted
                ? 'border-danger/40 text-danger bg-danger/5 hover:bg-danger/10'
                : 'border-edge text-ink-3 hover:text-ink hover:bg-bg-2',
            )}
          >
            <Heart className={cn('w-4 h-4', isWishlisted && 'fill-danger')} />
          </button>

          <button
            type="button"
            ref={sidebarToggleRef}
            onClick={() => {
              // Khung chat đang chiếm chỗ danh sách bài → đóng chat rồi hiện danh sách
              if (assistantOpen && isDesktop) { setAssistantOpen(false); setSidebarOpen(true); } else setSidebarOpen(v => !v);
            }}
            title={sidebarShown ? 'Ẩn danh sách bài học' : 'Hiện danh sách bài học'}
            aria-label={sidebarShown ? 'Ẩn danh sách bài học' : 'Hiện danh sách bài học'}
            aria-expanded={sidebarShown}
            className="w-8 h-8 rounded-md border border-edge grid place-items-center text-ink-3 hover:text-ink hover:bg-bg-2 transition-colors ml-1"
          >
            {sidebarShown
              ? <PanelRightClose className="w-4 h-4" />
              : <PanelRightOpen className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* ── Body ── */}
      <div className={cn('relative flex flex-1 min-h-0', assistantOpen && 'lg:pr-[420px]')}>
        {/* Cột bài học: phần đang mở (cuộn được) + thanh việc tiếp theo luôn nằm ở đáy */}
        <div className="flex flex-1 min-w-0 flex-col">
        <div ref={mainRef} data-lesson-scroll className="relative flex-1 min-h-0 overflow-y-auto">
          {mainView === 'video' && (
            <div className="bg-black">
              <div ref={videoFrameRef}
                className="relative mx-auto w-full aspect-video bg-black [&:fullscreen]:!max-w-none [&:fullscreen]:aspect-auto"
                style={{ maxWidth: `max(320px, calc((100vh - ${BELOW_VIDEO_PX}px) * 16 / 9))` }}
                onContextMenu={(e) => e.preventDefault()}>
                {lesson.hlsUrl && hlsUnsupported ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <AlertTriangle className="w-8 h-8 text-white/40" aria-hidden="true" />
                    <p className="text-[14px] text-white/80 max-w-sm leading-relaxed">
                      Trình duyệt này chưa phát được video đã mã hóa. Hãy mở bằng Chrome, Edge, Firefox
                      hoặc Safari bản mới.
                    </p>
                  </div>
                ) : lesson.hlsUrl && hlsFailedFor === lessonId ? (
                  <div role="alert" className="w-full h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <AlertTriangle className="w-8 h-8 text-white/40" aria-hidden="true" />
                    <p className="text-[14px] text-white/80 max-w-sm leading-relaxed">
                      Không tải được video. Máy chủ video đang không phản hồi — thử lại sau ít phút.
                    </p>
                    <button type="button"
                      onClick={() => { didSeekRef.current = false; setHlsFailedFor(null); setHlsAttempt((n) => n + 1); }}
                      className="inline-flex items-center gap-2 h-9 px-4 rounded-sm border border-white/25 text-[13px] font-semibold text-white hover:bg-white/10 transition-colors">
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Thử lại
                    </button>
                  </div>
                ) : lesson.hlsUrl ? (
                  <HlsPlayer
                    key={hlsAttempt}
                    ref={playerRef}
                    nativeFullscreen={false}
                    src={`${BASE_URL}${lesson.hlsUrl}`}
                    onReady={handleReady}
                    onError={() => setHlsFailedFor(lessonId)}
                    onUnsupported={() => setHlsUnsupported(true)}
                    onProgress={handleProgress}
                    onPlay={handlePlay}
                    onPause={handlePause}
                    onEnded={handleEnded}
                  />
                ) : !lesson.videoUrl ? (
                  // Học viên chỉ xem bản HLS mã hóa: video vừa tải lên còn đang mã hóa (hoặc lỗi) → chờ, tự hỏi lại
                  <VideoProcessing status={lesson.hlsStatus} onCheck={refetchLesson} />
                ) : (
                  // Bài xem thử / người soạn khóa: video chưa mã hóa xong → phát MP4 qua link có hạn
                  <Mp4Player
                    ref={playerRef}
                    nativeFullscreen={false}
                    src={lesson.videoUrl}
                    onReady={handleReady}
                    onError={handleVideoError}
                    onProgress={handleProgress}
                    onPlay={handlePlay}
                    onPause={handlePause}
                    onEnded={handleEnded}
                  />
                )}
                {hlsFailedFor !== lessonId && <VideoWatermark userId={user?.id} email={user?.email} />}
                <button type="button" onClick={frameFullscreen.toggle}
                  className="absolute top-2 right-2 z-10 grid place-items-center w-8 h-8 rounded-sm bg-black/55 text-white/80 hover:text-white hover:bg-black/75 transition-colors"
                  title={frameFullscreen.isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                  aria-label={frameFullscreen.isFullscreen ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'}>
                  {frameFullscreen.isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {mainView === 'video' && (
            <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8">
              <WatchMeter watch={watch} onSeek={handleSeekTo} />
              <VideoIntro lesson={lesson} sectionTitle={currentSection?.title} position={currentIdx + 1} total={allLessons.length}
                onDownload={handleDownload} onRead={() => setView('doc')} docDone={steps.find(s => s.id === 'doc')?.done} />
              <DiscussionSection lessonId={lessonId} canModerate={isStaffView} />
            </div>
          )}

          {mainView === 'doc' && (
            <LessonDocument
              key={lessonId}
              lesson={lesson}
              sectionTitle={currentSection?.title}
              position={currentIdx + 1}
              total={allLessons.length}
              scrollRef={mainRef}
              points={marks.points}
              onTogglePoint={handleTogglePoint}
              onProgress={handleReadProgress}
              onRead={handleRead}
              onDownload={handleDownload}
            >
              <DiscussionSection lessonId={lessonId} canModerate={isStaffView} />
            </LessonDocument>
          )}

          {mainView === 'exercise' && (
            <>
              <h1 className="sr-only">{lesson.title}: bài tập</h1>
              {/* Desktop: khung làm bài lấp đầy cột, chừa một dải ở đáy để biết còn phần thảo luận bên dưới */}
              <div className="border-b border-line lg:h-[calc(100%-56px)] lg:min-h-[480px]">
                <Suspense fallback={<p className="p-6 text-[13px] text-ink-3">Đang tải bài tập…</p>}>
                  <ExerciseWorkspace
                    lessonId={lessonId}
                    onSolved={() => {
                      queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
                      queryClient.invalidateQueries({ queryKey: ['enrollments'] });
                    }}
                  />
                </Suspense>
              </div>
              <div className="px-4 pb-6 sm:px-5"><DiscussionSection lessonId={lessonId} canModerate={isStaffView} className="mt-4 border-0 pt-0" /></div>
            </>
          )}

          {hasQuiz && (mainView === 'quiz' || quizMountedFor === lessonId) && (
            <div hidden={mainView !== 'quiz'} className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
              <h1 className="sr-only">{lesson.title}: quiz</h1>
              <QuizPanel
                key={quizData.quiz.id}
                quiz={quizData.quiz}
                mode={isStaffView ? 'staff' : quizUnpassed ? 'locked' : 'passed'}
                onPassed={handleQuizPassed}
                onReviewDoc={lesson.content?.trim() ? () => setView('doc') : null}
              />
              <DiscussionSection lessonId={lessonId} canModerate={isStaffView} />
            </div>
          )}

          {steps.length === 0 && gatesKnown && (
            <div className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
              <h1 className="font-display text-[24px] font-semibold text-ink">{lesson.title}</h1>
              <p className="mt-2 text-[15px] text-ink-2">Giảng viên chưa thêm video hay tài liệu cho bài này.</p>
              <DiscussionSection lessonId={lessonId} canModerate={isStaffView} />
            </div>
          )}
        </div>

        <LessonNextBar
          ref={nextBarRef}
          position={currentIdx + 1}
          total={allLessons.length}
          prevLesson={prevLesson}
          nextLesson={nextLesson}
          onPrev={() => prevLesson && handleSelectLesson(prevLesson.id)}
          onNext={goNext}
          action={action}
          strong={isStaffView || isCompleted || !currentStep || currentStep.done}
          busy={completeMutation.isPending}
          reading={mainView === 'doc'}
          onPrimary={handlePrimary}
          onSide={handleSide}
        />
        </div>

        {/* Điện thoại / tablet: danh sách bài là lớp phủ → chạm ra ngoài để đóng */}
        {sidebarShown && (
          <button type="button" aria-label="Đóng danh sách bài học" onClick={() => setSidebarOpen(false)}
            className="lg:hidden absolute inset-0 z-20 bg-black/50" />
        )}

        {/* Right: curriculum sidebar — toggleable + resizable */}
        <aside
          aria-label="Nội dung khóa học"
          style={{ width: sidebarShown ? sidebarWidth : 0 }}
          className={cn(
            'border-l border-edge flex flex-col overflow-hidden shrink-0 lg:relative transition-[width] duration-200 min-w-0 bg-bg-1',
            'max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:max-w-[85vw] max-lg:shadow-2xl',
            !sidebarShown && 'invisible border-l-0',
          )}>
          {/* Kéo mép trái để đổi bề rộng; nằm đè lên mép, không chiếm chỗ của cột bài học */}
          <div aria-hidden="true"
            className="absolute inset-y-0 left-0 z-10 hidden w-[6px] cursor-col-resize touch-none transition-colors hover:bg-accent/25 active:bg-accent/40 lg:block"
            onPointerDown={onResizeDown}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
            onPointerCancel={onResizeUp}
          />
          <LessonCurriculum sections={sections} currentLessonId={currentLessonId} skipped={skipped}
            visible={sidebarShown} onSelect={handleSelectLesson} />
        </aside>
      </div>

      {/* ── Vì sao chưa sang bài sau được ── */}
      {blockedBy === 'video' && (
        <WarningModal
          title="Bạn chưa xem đủ video"
          onClose={() => setBlockedBy(null)}
          actions={<Button onClick={() => { setBlockedBy(null); setView('video'); }}>Xem tiếp video</Button>}
        >
          <p className="text-sm text-ink-2 leading-[1.65]">
            Xem ít nhất <strong className="text-ink">{watch?.requiredPercent}%</strong> video để mở bài tiếp theo.
            Bạn đã xem <strong className="text-ink">{watch?.percent}%</strong>. Đoạn tua qua không được tính.
          </p>
        </WarningModal>
      )}
      {blockedBy === 'quiz' && (
        <WarningModal
          title="Cần hoàn thành quiz trước"
          onClose={() => setBlockedBy(null)}
          actions={
            <Button onClick={() => { setBlockedBy(null); setView('quiz'); }}>
              Quay lại làm quiz
            </Button>
          }
        >
          <p className="text-sm text-ink-2 leading-[1.65]">
            Bài học này có quiz bắt buộc. Bạn phải đạt{' '}
            <strong className="text-ink">{quizData?.quiz?.passScore ?? 80}%</strong>{' '}
            trở lên để mở bài tiếp theo.
          </p>
        </WarningModal>
      )}
    </div>
  );
}

/* ── Dưới video: tên bài, tài liệu đính kèm và lối sang phần đọc ── */
function VideoIntro({ lesson, sectionTitle, position, total, docDone, onDownload, onRead }) {
  return (
    <section aria-labelledby="lesson-title">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h1 id="lesson-title" className="font-display text-[22px] font-semibold leading-snug tracking-[-0.015em] text-ink text-balance">{lesson.title}</h1>
          <p className="mt-1 text-[14px] tabular-nums text-ink-3">
            {[sectionTitle, `Bài ${position} trên ${total}`, lesson.durationMinutes > 0 && `${lesson.durationMinutes} phút`].filter(Boolean).join(' · ')}
          </p>
        </div>
        {lesson.hasAttachment && (
          <Button size="sm" variant="ghost" onClick={onDownload} title="Mở tài liệu đính kèm" className="max-w-[260px]">
            <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{lesson.attachmentName || 'Tài liệu đính kèm'}</span>
          </Button>
        )}
      </div>
      {lesson.content?.trim() && (
        <button type="button" onClick={onRead}
          className="press group mt-5 flex w-full items-center gap-4 rounded-lg border border-edge bg-bg-1 px-4 py-3.5 text-left hover:border-accent/50 hover:bg-accent/5">
          <FileText className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-ink">{docDone ? 'Đọc lại tài liệu của bài' : 'Bài này có tài liệu đọc kèm'}</span>
            <span className="block text-[13px] text-ink-3">Đọc khoảng {readingMinutes(lesson.content)} phút</span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-ink-3 group-hover:text-accent" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

/* ── Quiz Panel ───────────────────────────────────────────────── */
const QUIZ_MODE = {
  staff: { text: 'Xem trước — kết quả không được lưu', cls: 'bg-accent text-accent-ink ring-1 ring-inset ring-accent/30' },
  locked: { text: 'Bắt buộc để hoàn thành bài học', cls: 'bg-warn/10 text-warn border border-warn/25' },
  passed: { text: 'Đã đạt', cls: 'bg-success text-success-ink border border-edge' },
};

function QuizPanel({ quiz, mode = 'locked', onPassed, onReviewDoc }) {
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [unansweredModal, setUnansweredModal] = useState(false);
  const [retryAt, setRetryAt] = useState(null); // mốc được làm lại sau lần chưa đạt
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setRetryAt(quiz?.retryAfterSeconds > 0 ? Date.now() + quiz.retryAfterSeconds * 1000 : null);
  }, [quiz?.id, quiz?.retryAfterSeconds]);

  useEffect(() => {
    if (!retryAt) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [retryAt]);

  if (!quiz) {
    return <p className="text-[13px] text-ink-3">Bài học này chưa có quiz</p>;
  }

  const waitSeconds = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;

  const latestAttempt = quiz.latestAttempt;
  const showResult = result ?? (latestAttempt && !retrying ? latestAttempt : null);
  const modeInfo = QUIZ_MODE[mode] ?? QUIZ_MODE.locked;

  // answers[questionId] luôn là mảng optionId; câu nhiều đáp án bật / tắt từng lựa chọn
  const handleSelect = (question, optionId) =>
    setAnswers(prev => {
      const current = prev[question.id] ?? [];
      if (question.type !== 'multiple') return { ...prev, [question.id]: [optionId] };
      const next = current.includes(optionId) ? current.filter(id => id !== optionId) : [...current, optionId];
      return { ...prev, [question.id]: next };
    });

  const handleSubmit = async () => {
    if (quiz.questions.some(q => !answers[q.id]?.length)) {
      setUnansweredModal(true);
      return;
    }
    setSubmitting(true);
    try {
      const payload = quiz.questions.map(q => ({ questionId: q.id, optionIds: answers[q.id] }));
      const { data } = await api.post(`/api/quizzes/${quiz.id}/attempt`, { answers: payload });
      setResult(data);
      setRetrying(false);
      setAnswers({});
      if (data.retryAfterSeconds) setRetryAt(Date.now() + data.retryAfterSeconds * 1000);
      if (data.passed) onPassed();
    } catch (err) {
      const retryAfter = err?.response?.data?.retryAfterSeconds;
      if (retryAfter) setRetryAt(Date.now() + retryAfter * 1000);
      toast.error(apiMessage(err, 'Chưa nộp được quiz. Câu trả lời vẫn được giữ — thử nộp lại.'));
    } finally { setSubmitting(false); }
  };

  const header = (
    <div className="max-w-5xl flex flex-wrap items-start justify-between gap-x-4 gap-y-2 mb-4">
      <div className="min-w-0">
        <h2 className="font-display font-semibold text-[17px] leading-snug text-ink">{quiz.title || 'Quiz'}</h2>
        <p className="mt-0.5 text-[13px] text-ink-3">
          {quiz.questions.length} câu · cần đạt {quiz.passScore}% để hoàn thành bài học
        </p>
      </div>
      <span className={cn('shrink-0 rounded-sm px-2.5 py-1 text-[12px] font-medium', modeInfo.cls)}>
        {modeInfo.text}
      </span>
    </div>
  );

  /* ── Result view ── */
  if (showResult) {
    const passed = showResult.passed ?? (showResult.score >= quiz.passScore);
    return (
      <div className="pb-5">
        {header}
        <div className={cn(
          'max-w-5xl flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border px-5 py-4',
          passed ? 'border-success bg-bg-1 shadow-md' : 'border-edge bg-bg-1 shadow-md',
        )}>
          <p className={cn('font-display text-[32px] font-semibold leading-none tabular-nums', passed ? 'text-success' : 'text-ink')}>
            {showResult.score}%
          </p>
          <div className="flex-1 min-w-[180px]">
            <p className={cn('flex items-center gap-1.5 text-[14px] font-semibold', passed ? 'text-success' : 'text-ink')}>
              {passed && <Check className="w-4 h-4" aria-hidden="true" />}
              {passed ? 'Đã qua quiz' : `Chưa đạt — cần ${quiz.passScore}% để qua`}
            </p>
            {showResult.total != null && (
              <p className="mt-0.5 font-mono text-[12px] text-ink-3 tabular-nums">
                {showResult.correct} / {showResult.total} câu đúng
              </p>
            )}
          </div>
          {!passed && onReviewDoc && <Button size="sm" variant="quiet" onClick={onReviewDoc}>Xem lại tài liệu</Button>}
          <Button size="sm" variant="ghost"
            disabled={!passed && waitSeconds > 0}
            onClick={() => { setResult(null); setRetrying(true); setAnswers({}); }}>
            {passed ? 'Làm lại quiz' : waitSeconds > 0 ? `Làm lại sau ${waitSeconds} giây` : 'Làm lại để đạt'}
          </Button>
        </div>
      </div>
    );
  }

  const answeredCount = quiz.questions.filter(q => answers[q.id]?.length).length;

  /* ── Question form ── */
  return (
    <div>
      {header}

      <ol className="max-w-5xl space-y-5">
        {quiz.questions.map((q, qi) => {
          const multiple = q.type === 'multiple';
          const labelId = `quiz-q-${q.id}`;
          return (
            <li key={q.id}>
              <div id={labelId} className="flex gap-1.5">
                <span className="font-mono text-[14px] text-ink-3 leading-snug shrink-0">{qi + 1}.</span>
                <div className="min-w-0 flex-1">
                  <RichContent content={q.question} className="text-[14px] font-medium text-ink leading-snug [&_p]:mb-1.5 [&_p:last-child]:mb-0 [&_pre]:my-2 [&_pre]:text-[13px] [&_pre]:leading-[1.6]" />
                  {multiple && <span className="text-[12px] font-normal text-accent">(chọn tất cả đáp án đúng)</span>}
                </div>
              </div>
              <div role={multiple ? 'group' : 'radiogroup'} aria-labelledby={labelId}
                className="mt-2 grid gap-2 sm:grid-cols-2">
                {q.options.map(o => {
                  const selected = !!answers[q.id]?.includes(o.id);
                  return (
                    <button key={o.id} type="button" role={multiple ? 'checkbox' : 'radio'} aria-checked={selected}
                      onClick={() => handleSelect(q, o.id)}
                      className={cn(
                        'flex items-start gap-2.5 w-full text-left px-3 py-2 rounded-lg border text-[13px] leading-snug transition-colors',
                        selected
                          ? 'border-accent bg-accent/10 text-ink'
                          : 'border-edge bg-bg hover:border-accent hover:bg-bg-1 text-ink-2',
                      )}>
                      <span aria-hidden="true" className={cn(
                        'mt-[2px] w-3.5 h-3.5 shrink-0 border grid place-items-center',
                        multiple ? 'rounded-[3px]' : 'rounded-full',
                        selected ? 'border-accent bg-accent' : 'border-ink-3',
                      )}>
                        {selected && (multiple
                          ? <Check className="w-2.5 h-2.5 text-bg" strokeWidth={3} />
                          : <span className="w-1.5 h-1.5 rounded-full bg-bg" />)}
                      </span>
                      <span className="min-w-0 break-words">{o.text}</span>
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>

      {/* Thanh nộp bài dính đáy khi cuộn — luôn thấy số câu đã trả lời */}
      <div className="sticky bottom-0 z-10 -mx-4 sm:-mx-6 mt-5 px-4 sm:px-6 py-3 border-t border-line bg-bg">
        <div className="max-w-5xl flex items-center justify-between gap-3">
          <p className="text-[13px] text-ink-3 tabular-nums">
            Đã trả lời <span className="text-ink font-semibold">{answeredCount}/{quiz.questions.length}</span> câu
          </p>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Đang chấm…' : 'Nộp quiz'}
          </Button>
        </div>
      </div>

      {/* Unanswered questions modal */}
      {unansweredModal && (() => {
        const unanswered = quiz.questions
          .map((q, i) => ({ idx: i + 1, q }))
          .filter(({ q }) => !answers[q.id]?.length);
        return (
          <WarningModal
            title="Bạn chưa trả lời hết câu hỏi"
            onClose={() => setUnansweredModal(false)}
            actions={
              <Button onClick={() => setUnansweredModal(false)}>
                Quay lại làm bài
              </Button>
            }
          >
            <p className="text-sm text-ink-2 mb-3">
              Còn <strong className="text-ink">{unanswered.length}</strong> câu chưa được trả lời:
            </p>
            <ul className="space-y-1.5">
              {unanswered.map(({ idx, q }) => (
                <li key={q.id} className="flex items-start gap-2 text-sm text-ink-2">
                  <span className="font-mono text-accent shrink-0">#{idx}</span>
                  <span className="line-clamp-2">{q.question}</span>
                </li>
              ))}
            </ul>
          </WarningModal>
        );
      })()}
    </div>
  );
}

/* ── Thảo luận: nằm cuối mọi phần của bài ── */
function DiscussionSection({ lessonId, canModerate, className }) {
  const { data } = useQuery({
    queryKey: ['discussions', lessonId],
    queryFn: () => api.get(`/api/lessons/${lessonId}/discussions`).then(r => r.data),
    staleTime: 30_000,
  });
  const total = data?.total ?? 0;
  return (
    <section aria-labelledby="discussion-title" className={cn('mt-12 max-w-3xl border-t border-edge pt-8', className)}>
      <h2 id="discussion-title" className="mb-4 font-display text-[19px] font-semibold tracking-[-0.01em] text-ink">
        Thảo luận{total > 0 && <span className="ml-2 text-[15px] font-medium tabular-nums text-ink-3">{total}</span>}
      </h2>
      <DiscussionPanel lessonId={lessonId} canModerate={canModerate} />
    </section>
  );
}

/* ── Discussion Panel ────────────────────────────────────────── */
function DiscussionPanel({ lessonId, canModerate }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const queryKey = ['discussions', lessonId];

  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: () => api.get(`/api/lessons/${lessonId}/discussions`).then(r => r.data),
    staleTime: 30_000,
  });

  const discussions = data?.discussions ?? [];

  const postMutation = useMutation({
    mutationFn: ({ content, parentId }) =>
      api.post(`/api/lessons/${lessonId}/discussions`, { content, parentId }),
    onSuccess: () => qc.invalidateQueries({ queryKey }),
    onError: (err) => toast.error(apiMessage(err, 'Chưa gửi được bình luận. Thử lại sau giây lát.')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => api.delete(`/api/discussions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey }),
    onError: (err) => toast.error(apiMessage(err, 'Chưa xóa được bình luận. Thử lại sau giây lát.')),
  });

  const editMutation = useMutation({
    mutationFn: ({ id, content }) => api.put(`/api/discussions/${id}`, { content }),
    onSuccess: () => qc.invalidateQueries({ queryKey }),
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được chỉnh sửa. Thử lại sau giây lát.')),
  });

  return (
    <div className="space-y-5">
      {/* New comment form */}
      <CommentForm
        placeholder="Hỏi giảng viên hoặc chia sẻ với học viên khác…"
        onSubmit={(content) => postMutation.mutate({ content })}
        submitting={postMutation.isPending}
      />

      {isLoading && (
        <div className="space-y-3">
          {[...Array(2)].map((_, i) => (
            <div key={i} className="animate-pulse h-16 bg-bg-2 rounded-lg" />
          ))}
        </div>
      )}

      {!isLoading && discussions.length === 0 && (
        <p className="text-[13px] text-ink-3">
          Chưa có ai hỏi ở bài này. Vướng chỗ nào, cứ hỏi giảng viên ở đây.
        </p>
      )}

      {discussions.map(d => (
        <CommentItem
          key={d.id}
          comment={d}
          currentUserId={user?.id}
          canModerate={canModerate}
          onReply={(content) => postMutation.mutate({ content, parentId: d.id })}
          onDelete={(id) => deleteMutation.mutate(id)}
          onEdit={(id, content) => editMutation.mutate({ id, content })}
          replying={postMutation.isPending}
        />
      ))}
    </div>
  );
}

function CommentItem({ comment, currentUserId, canModerate, onReply, onDelete, onEdit, replying }) {
  const [showReplyForm, setShowReplyForm] = useState(false);
  const [editing, setEditing] = useState(false);

  const isOwn = comment.author.id === currentUserId;

  const avatar = comment.author.avatar;
  const initials = comment.author.name?.[0]?.toUpperCase() ?? '?';

  return (
    <div className="space-y-3">
      {/* Main comment */}
      <div className="flex gap-3">
        <div className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-mono font-semibold text-[11px] text-accent mt-0.5"
          style={{ background: avatar ? undefined : 'rgb(var(--accent) / 0.12)' }}>
          {avatar
            ? <img src={avatar} alt="" className="w-7 h-7 rounded-full object-cover" />
            : initials}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-medium text-[13px] text-ink">{comment.author.name}</span>
            <span className="font-mono text-[11px] text-ink-3">
              {new Date(comment.createdAt).toLocaleDateString('vi-VN')}
            </span>
          </div>

          {editing ? (
            <CommentForm
              initialValue={comment.content}
              placeholder="Sửa bình luận…"
              onSubmit={(content) => { onEdit(comment.id, content); setEditing(false); }}
              onCancel={() => setEditing(false)}
              submitting={false}
            />
          ) : (
            <p className="text-[13px] text-ink-2 leading-relaxed">{comment.content}</p>
          )}

          {!editing && (
            <div className="flex items-center gap-3 mt-1.5">
              <button
                onClick={() => setShowReplyForm(v => !v)}
                className="font-mono text-[11px] text-ink-3 hover:text-accent transition-colors flex items-center gap-1">
                <CornerDownRight className="w-3 h-3" /> Trả lời
              </button>
              {isOwn && (
                <button onClick={() => setEditing(true)}
                  className="font-mono text-[11px] text-ink-3 hover:text-ink transition-colors flex items-center gap-1">
                  <Edit2 className="w-3 h-3" /> Sửa
                </button>
              )}
              {(isOwn || canModerate) && (
                <button onClick={() => window.confirm('Xóa bình luận này? Mọi câu trả lời bên dưới cũng bị xóa theo.') && onDelete(comment.id)}
                  className="font-mono text-[11px] text-ink-3 hover:text-danger transition-colors flex items-center gap-1">
                  <Trash2 className="w-3 h-3" /> Xóa
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Replies */}
      {comment.replies?.length > 0 && (
        <div className="ml-10 space-y-3 pl-3 border-l border-line">
          {comment.replies.map(r => {
            const rInitials = r.author.name?.[0]?.toUpperCase() ?? '?';
            return (
              <div key={r.id} className="flex gap-2.5">
                <div className="shrink-0 w-6 h-6 rounded-full grid place-items-center font-mono font-semibold text-[11px] text-accent mt-0.5"
                  style={{ background: r.author.avatar ? undefined : 'rgb(var(--accent) / 0.12)' }}>
                  {r.author.avatar
                    ? <img src={r.author.avatar} alt="" className="w-6 h-6 rounded-full object-cover" />
                    : rInitials}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-medium text-[12px] text-ink">{r.author.name}</span>
                    <span className="font-mono text-[11px] text-ink-3">
                      {new Date(r.createdAt).toLocaleDateString('vi-VN')}
                    </span>
                  </div>
                  <p className="text-[13px] text-ink-2 leading-relaxed">{r.content}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reply form */}
      {showReplyForm && (
        <div className="ml-10">
          <CommentForm
            placeholder="Viết câu trả lời…"
            onSubmit={(content) => { onReply(content); setShowReplyForm(false); }}
            onCancel={() => setShowReplyForm(false)}
            submitting={replying}
          />
        </div>
      )}
    </div>
  );
}

function CommentForm({ placeholder, initialValue = '', onSubmit, onCancel, submitting }) {
  const [value, setValue] = useState(initialValue);

  const handleSubmit = () => {
    if (!value.trim()) return;
    onSubmit(value.trim());
    if (!initialValue) setValue('');
  };

  return (
    <div className="space-y-2">
      <textarea
        aria-label={placeholder}
        value={value}
        onChange={e => setValue(e.target.value)}
        placeholder={placeholder}
        rows={2}
        className="field resize-none"
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit();
        }}
      />
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={submitting || !value.trim()}
          className="flex items-center gap-1.5"
        >
          <Send className="w-3 h-3" />
          {submitting ? 'Đang gửi…' : 'Gửi'}
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>Hủy</Button>
        )}
        <span className="ml-auto text-[12px] text-ink-3 [@media(pointer:coarse)]:hidden">Ctrl+Enter để gửi</span>
      </div>
    </div>
  );
}

/* ── Skeleton ─────────────────────────────────────────────────── */
function PlayerSkeleton() {
  return (
    <div className="h-screen flex flex-col bg-bg animate-pulse">
      <div className="h-14 bg-bg-2 border-b border-line shrink-0" />
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 min-w-0">
          <div className="w-full aspect-video max-h-[calc(100vh-286px)] bg-bg-3" />
          <div className="px-6 py-4 space-y-2">
            <div className="h-5 w-1/2 rounded bg-bg-2" />
            <div className="h-3 w-1/4 rounded bg-bg-2" />
          </div>
        </div>
        <div className="hidden lg:block w-[320px] border-l border-line bg-bg-1" />
      </div>
    </div>
  );
}
