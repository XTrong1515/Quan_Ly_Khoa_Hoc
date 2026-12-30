import { useState, useRef, useEffect, useId, useMemo, useCallback, lazy, Suspense } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ArrowRight, Check, Paperclip,
  PanelRightClose, PanelRightOpen, AlertTriangle, Lock, X, Maximize2, Minimize2, RefreshCw, FileText, Trophy, Award,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { InstructorAvatar } from '@/components/instructor-avatar.jsx';
import { RichContent } from '@/components/rich-content.jsx';
import { HlsPlayer, Mp4Player } from '@/components/video/hls-player.jsx';
import { LessonAssistant } from '@/components/ai/lesson-assistant.jsx';
import { DiscussionSection } from '@/components/lesson/discussion-section.jsx';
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
import { NotificationsBell } from '@/components/layout/notifications-bell.jsx';
import { useAuth } from '@/store/auth';

const LESSON_REFRESH_MS = 30_000;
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
  const { user, role } = useAuth();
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
  const [lockedOpen, setLockedOpen] = useState(false); // hộp thoại vì sao bài vừa bấm chưa mở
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

  const { data, isLoading, error, refetch: refetchLesson } = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: () => api.get(`/api/lessons/${lessonId}`).then(r => r.data),
    staleTime: 0,
    // Mỗi lần tải lại là 1 presigned URL mới → trình phát nạp lại video. Không refetch khi quay lại tab;
    // link hết hạn đã có handleVideoError (MP4) / HlsPlayer tự xử lý
    refetchOnWindowFocus: false,
    // 403 (chưa đăng ký) / 404 (bài đã bị gỡ hoặc ẩn) thử lại cũng vậy → báo ngay, không treo khung tải ~3 s
    retry: (failCount, err) => ![403, 404].includes(err?.response?.status) && failCount < 2,
  });
  // Đang học mà lần tự cập nhật rớt mạng thì học tiếp; chỉ dừng khi mất quyền / bài bị gỡ hoặc chưa tải được gì
  const isError = !!error && (!data || [403, 404].includes(error.response?.status));

  // Không có link MP4 (video HLS hoặc bài chỉ có chữ) thì tải lại không đụng tới trình phát → mục lục, nội dung tự cập nhật.
  // Không dùng refetchInterval: đang xem video thì mỗi 10 s cache được ghi tiến độ, bộ đếm bị đặt lại và không bao giờ chạy.
  const canRefresh = !!data && !data.lesson?.videoUrl;
  useEffect(() => {
    if (!canRefresh) return undefined;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refetchLesson(); }, LESSON_REFRESH_MS);
    return () => clearInterval(timer);
  }, [canRefresh, refetchLesson]);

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

  // Bài có quiz / bài tập: đạt mới tính hoàn thành (BE trả 409 nếu bấm thẳng).
  // Quiz: đạt một lần là đủ (như máy chủ) — làm lại trượt không biến bài thành "chưa xong".
  const hasQuiz = !!quizData?.quiz?.questions?.length;
  const quizUnpassed = hasQuiz && !quizData.quiz.everPassed;
  const exerciseUnsolved = !!(exerciseData?.exercise && !exerciseData.exercise.solved);
  const isStaffView = !!data?.staffView;

  const isCompleted = !!data?.progress?.isCompleted;
  const [marks, updateMarks] = useLessonMarks(user?.id, lessonId, !isStaffView);

  // Xem tối thiểu: máy chủ tính từ các đoạn đã phát thật. Bài đã hoàn thành từ trước thì không đòi xem lại.
  const watch = isStaffView ? null : data?.progress?.watch ?? null;
  const videoRequired = !!watch?.required && !isCompleted;
  const videoDone = watch?.required ? watch.met || (isCompleted && marks.video) : marks.video;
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
      // Bài đã hoàn thành rồi mới thêm bài tập / quiz: không bắt học lại (máy chủ cũng không khóa lại)
      id: 'exercise', label: 'Bài tập', go: 'Làm bài tập', required: !isCompleted, done: !exerciseUnsolved,
      waitHint: 'Nộp bài đúng hết test để hoàn thành bài học.',
    },
    hasQuiz && {
      id: 'quiz', label: 'Quiz', go: 'Làm quiz', required: !isCompleted, done: !quizUnpassed,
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
    const body = error?.response?.data;
    // Link cũ, thông báo hoặc gõ thẳng địa chỉ tới bài chưa tới lượt → đưa về bài đang cần học
    if (body?.code === 'LESSON_LOCKED') {
      toast.message(body.message);
      navigate(`/learn/${body.courseId}/${body.openLesson.id}`, { replace: true });
    } else if (error?.response?.status === 403) {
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

  /** Bài vừa hoàn thành → mục lục mở bài kế, "Học tiếp" / "Vào học" trỏ bài mới. */
  const refreshProgress = () => {
    // Khóa chưa xong mà vừa có tiến độ mới → lần tải lại tới cho biết đã học hết khóa chưa (hiện bảng chúc mừng)
    if (!courseDone) awaitingFinishRef.current = courseId;
    queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
    queryClient.invalidateQueries({ queryKey: ['enrollments'] });
    queryClient.invalidateQueries({ queryKey: ['course'] });
  };

  /* ── Mark complete mutation ── */
  const completeMutation = useMutation({
    mutationFn: () => api.post(`/api/lesson-progress/${lessonId}/complete`),
    onSuccess: (_res, next) => {
      toast.success('Đã hoàn thành bài học');
      refreshProgress();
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
  // Bài cuối cùng đang mở = bài phải học xong để mở bài kế; missing: phần bắt buộc còn thiếu của bài đang xem
  const blocker = allLessons.findLast((l) => !l.locked) ?? null;
  const missing = steps.filter((s) => s.required && !s.done);

  // Học xong bài cuối cùng của khóa ngay trong phiên này → bảng hoàn thành khóa (chỉ một lần, không hiện lại khi xem lại bài cũ)
  const courseDone = !isStaffView && allLessons.length > 0 && allLessons.every((l) => l.isCompleted);
  const awaitingFinishRef = useRef(null);
  const [finishedOpen, setFinishedOpen] = useState(false);
  // Chứng nhận được cấp khi server thấy khóa đã hoàn thành → chỉ hỏi khi bảng hoàn thành mở
  const { data: myCertificates } = useQuery({
    queryKey: ['certificates', 'me'],
    queryFn: () => api.get('/api/certificates/me').then((r) => r.data.certificates),
    enabled: finishedOpen,
  });
  const certificate = myCertificates?.find((c) => String(c.courseId) === String(courseId));
  useEffect(() => {
    if (courseDone && awaitingFinishRef.current === courseId) {
      awaitingFinishRef.current = null;
      setFinishedOpen(true);
    }
  }, [courseDone, courseId]);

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
  const renewVideoLink = () => {
    lastRefreshRef.current = Date.now();
    resumeAtRef.current = secondsRef.current;
    refetchLesson();
  };
  const handleVideoError = () => {
    if (data?.lesson?.videoSource !== 'storage') return;
    if (Date.now() - lastRefreshRef.current < 10_000) {
      toast.error('Video bị gián đoạn.', { id: 'video-interrupted', duration: 30_000, action: { label: 'Phát tiếp', onClick: renewVideoLink } });
      return;
    }
    renewVideoLink();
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
    // Máy chủ quyết định bài nào mở (services/lesson-access.js); ở đây chỉ giải thích thay vì mở ra lỗi
    if (allLessons.find(l => l.id === id)?.locked) {
      setLockedOpen(true);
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
    refreshProgress();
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
  // Khóa đã ngừng bán / đang sửa không còn trang công khai (404) → đưa về nơi người xem quản lý khóa của mình
  const isPublished = lesson.courseStatus === 'PUBLISHED';
  const courseHref = isPublished ? `/courses/${lesson.courseSlug}`
    : !isStaffView ? '/me' : role === 'admin' ? '/admin/courses' : '/instructor/courses';
  const reviewHref = isPublished ? `/courses/${lesson.courseSlug}?tab=reviews` : null;
  const baseAction = gatesKnown
    ? nextAction({ steps, currentId: mainView, isCompleted, isStaff: isStaffView, lessons: allLessons, currentIdx })
    : { kind: 'wait', hint: '' };
  const action = baseAction.kind === 'finished' && reviewHref
    ? { ...baseAction, side: { to: reviewHref, label: 'Đánh giá khóa học' } }
    : baseAction;
  // Bài chỉ có bài tập / quiz (không video, không tài liệu): tài liệu đính kèm không còn chỗ nào khác để mở
  const attachmentHere = lesson.hasAttachment && !lesson.hasVideo && !lesson.content?.trim();

  const handlePrimary = () => {
    if (action.kind === 'step') setView(action.step.id);
    else if (action.kind === 'complete') completeMutation.mutate(action.lesson?.id ?? null);
    else if (action.kind === 'lesson') handleSelectLesson(action.lesson.id);
    else if (action.kind === 'finished') navigate('/me');
  };
  const handleSide = (side) => {
    if (side.to) navigate(side.to);
    else if (side.step) setView(side.step.id);
    else handleSelectLesson(side.lesson.id);
  };

  return (
    <div className="h-screen flex flex-col bg-bg overflow-hidden">
      <Seo title={`${lesson.title} — ${lesson.courseTitle} · LearningJS`} />
      {/* ── Top bar ── */}
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-edge bg-bg-1 px-3 sm:px-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex h-14 min-w-0 items-center">
          <Link to={courseHref} aria-label={isPublished ? `Về trang khóa học ${lesson.courseTitle}` : `Rời bài học, về danh sách khóa học (${lesson.courseTitle})`}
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

          <NotificationsBell className="h-8 w-8 rounded-md text-ink-3 hover:text-ink" />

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
              {attachmentHere && <AttachmentBar lesson={lesson} onDownload={handleDownload} />}
              {/* Desktop: khung làm bài lấp đầy cột, chừa một dải ở đáy để biết còn phần thảo luận bên dưới */}
              <div className="border-b border-line lg:h-[calc(100%-56px)] lg:min-h-[480px]">
                <Suspense fallback={<p className="p-6 text-[13px] text-ink-3">Đang tải bài tập…</p>}>
                  <ExerciseWorkspace
                    lessonId={lessonId}
                    onSolved={refreshProgress}
                  />
                </Suspense>
              </div>
              <div className="px-4 pb-6 sm:px-5"><DiscussionSection lessonId={lessonId} canModerate={isStaffView} className="mt-4 border-0 pt-0" /></div>
            </>
          )}

          {hasQuiz && (mainView === 'quiz' || quizMountedFor === lessonId) && (
            <div hidden={mainView !== 'quiz'} className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
              <h1 className="sr-only">{lesson.title}: quiz</h1>
              {attachmentHere && <AttachmentButton lesson={lesson} onDownload={handleDownload} className="mb-5" />}
              <QuizPanel
                key={quizData.quiz.id}
                quiz={quizData.quiz}
                mode={isStaffView ? 'staff' : !quizUnpassed ? 'passed' : isCompleted ? 'optional' : 'locked'}
                onPassed={handleQuizPassed}
                onChanged={async () => (await refetchQuiz()).data?.quiz ?? null}
                onReviewDoc={lesson.content?.trim() ? () => setView('doc') : null}
              />
              <DiscussionSection lessonId={lessonId} canModerate={isStaffView} />
            </div>
          )}

          {steps.length === 0 && gatesKnown && (
            <div className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
              <h1 className="font-display text-[24px] font-semibold text-ink">{lesson.title}</h1>
              {lesson.hasAttachment ? (
                <>
                  <p className="mt-2 text-[15px] text-ink-2">Nội dung bài này nằm trong tài liệu đính kèm.</p>
                  <AttachmentButton lesson={lesson} onDownload={handleDownload} className="mt-4" />
                </>
              ) : (
                <p className="mt-2 text-[15px] text-ink-2">Giảng viên chưa thêm video hay tài liệu cho bài này.</p>
              )}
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
      {lockedOpen && blocker && (
        <WarningModal
          icon={Lock}
          title="Bài này chưa mở"
          onClose={() => setLockedOpen(false)}
          actions={blocker.id !== currentLessonId ? (
            <Button onClick={() => { setLockedOpen(false); handleSelectLesson(blocker.id); }}>Đến bài cần học</Button>
          ) : missing.length ? (
            <Button onClick={() => { setLockedOpen(false); setView(missing[0].id); }}>{missing[0].go}</Button>
          ) : (
            <Button disabled={completeMutation.isPending}
              onClick={() => { setLockedOpen(false); completeMutation.mutate(null); }}>Hoàn thành bài này</Button>
          )}
        >
          <p className="text-sm text-ink-2 leading-[1.65]">
            Các bài mở lần lượt. Học xong bài <strong className="text-ink">“{blocker.title}”</strong> để mở bài tiếp theo.
          </p>
          {blocker.id === currentLessonId && missing.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
              {missing.map((s) => (
                <li key={s.id} className="flex gap-2">
                  <span aria-hidden="true" className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
                  <span><strong className="text-ink">{s.label}:</strong> {s.waitHint}</span>
                </li>
              ))}
            </ul>
          )}
        </WarningModal>
      )}

      {/* ── Vừa học hết khóa ── */}
      {finishedOpen && (
        <WarningModal
          icon={Trophy}
          title="Bạn đã học hết khóa này"
          onClose={() => setFinishedOpen(false)}
          actions={(
            <>
              {reviewHref
                ? <Link to={reviewHref}><Button variant="ghost">Đánh giá khóa học</Button></Link>
                : <Link to="/me"><Button variant="ghost">Về khóa học của tôi</Button></Link>}
              {certificate && <Link to={`/certificates/${certificate.code}`}><Button><Award className="w-4 h-4" aria-hidden="true" /> Xem chứng nhận</Button></Link>}
            </>
          )}
        >
          <p className="text-sm text-ink-2 leading-[1.65]">
            Bạn đã hoàn thành mọi bài của <strong className="text-ink">“{lesson.courseTitle}”</strong>. Các bài vẫn mở để bạn xem lại bất cứ lúc nào.
            {certificate && <> Chứng nhận hoàn thành của bạn đã sẵn sàng — có mã xác minh để chia sẻ.</>}
          </p>
          {reviewHref && (
            <p className="mt-2 text-sm text-ink-2 leading-[1.65]">Vài dòng nhận xét của bạn giúp người học sau chọn được khóa phù hợp.</p>
          )}
        </WarningModal>
      )}
    </div>
  );
}

/* ── Tài liệu đính kèm (PDF…) — mở qua link ngắn hạn ── */
function AttachmentButton({ lesson, onDownload, className }) {
  return (
    <Button size="sm" variant="ghost" onClick={onDownload} title="Mở tài liệu đính kèm" className={cn('max-w-[260px]', className)}>
      <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{lesson.attachmentName || 'Tài liệu đính kèm'}</span>
    </Button>
  );
}

/** Dải mỏng trên khung làm bài tập: khung đó lấp đầy cột nên không còn chỗ nào khác cho tài liệu đính kèm. */
function AttachmentBar({ lesson, onDownload }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2 sm:px-5">
      <span className="text-[13px] text-ink-3">Bài này có tài liệu đính kèm</span>
      <AttachmentButton lesson={lesson} onDownload={onDownload} />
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
          {lesson.instructor && (
            <Link to={`/instructors/${lesson.instructor.id}`} className="group mt-3 inline-flex items-center gap-2.5 text-[13px] text-ink-3">
              <InstructorAvatar instructor={lesson.instructor} className="h-8 w-8 text-[13px]" />
              <span>Giảng viên <span className="font-semibold text-ink group-hover:text-accent group-hover:underline">{lesson.instructor.name}</span></span>
            </Link>
          )}
        </div>
        {lesson.hasAttachment && <AttachmentButton lesson={lesson} onDownload={onDownload} />}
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
  // Quiz thêm vào sau khi bài đã hoàn thành: làm để ôn, không bắt buộc
  optional: { text: 'Không bắt buộc — bài đã hoàn thành', cls: 'bg-bg-2 text-ink-2 border border-edge' },
  passed: { text: 'Đã đạt', cls: 'bg-success text-success-ink border border-edge' },
};

/**
 * Giữ câu đã chọn khi quiz vừa được giảng viên sửa: chỉ những câu y nguyên (đề, loại, đáp án) và còn đủ đáp án.
 * Câu đã đổi phải chọn lại — chấm tiếp trên đáp án cũ là tính sai oan.
 */
function keepUnchangedAnswers(answers, before, after) {
  const sig = (q) => JSON.stringify([q.question, q.type, q.options.map((o) => [o.id, o.text])]);
  const old = new Map(before.questions.map((q) => [q.id, sig(q)]));
  return Object.fromEntries(after.questions
    .filter((q) => answers[q.id]?.length && old.get(q.id) === sig(q))
    .map((q) => [q.id, answers[q.id]]));
}

function QuizPanel({ quiz, mode = 'locked', onPassed, onChanged, onReviewDoc }) {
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
      if (err?.response?.data?.code === 'QUIZ_CHANGED') {
        toast.message('Giảng viên vừa sửa quiz này', {
          description: 'Câu hỏi đã được tải lại. Câu nào bị sửa cần chọn lại đáp án rồi nộp lần nữa.', duration: 8000,
        });
        const fresh = await onChanged?.();
        setAnswers((prev) => (fresh ? keepUnchangedAnswers(prev, quiz, fresh) : {}));
        return;
      }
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
          {quiz.questions.length} câu · cần đạt {quiz.passScore}%{mode === 'locked' ? ' để hoàn thành bài học' : ''}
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
    // Đã qua từ trước, lần làm lại này trượt: vẫn tính là đã qua quiz
    const passedBefore = !passed && quiz.everPassed && !result;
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
              {passed ? 'Đã qua quiz' : passedBefore
                ? `Lần làm lại này chưa đạt ${quiz.passScore}% — bạn đã qua quiz từ trước nên bài vẫn tính là xong`
                : `Chưa đạt — cần ${quiz.passScore}% để qua`}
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
            {!passed && waitSeconds > 0 ? `Làm lại sau ${waitSeconds} giây` : passed || passedBefore ? 'Làm lại quiz' : 'Làm lại để đạt'}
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
