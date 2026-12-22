import { useState, useRef, useEffect, useId, Children, isValidElement, cloneElement } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Plus, Edit2, Trash2, X, ChevronDown, ChevronUp,
  GripVertical, ImageIcon, Link2, Upload, ListChecks, Code2, Loader2, Eye, EyeOff, PlayCircle,
} from 'lucide-react';
import axios from 'axios';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { cn } from '@/lib/utils';
import { RichContent } from '@/components/rich-content.jsx';
import { ExerciseEditorModal } from '@/components/exercise/exercise-editor-modal.jsx';
import { AiQuizGenerator } from '@/components/ai/ai-quiz-generator.jsx';
import { QuizImportPanel } from '@/components/quiz-import.jsx';
import { THUMB_SWATCHES } from '@/components/course-thumb.jsx';
import { LessonContentEditor } from '@/components/ai/lesson-content-editor.jsx';
import { askConfirm } from '@/lib/confirm';

/*
 * Bộ soạn khóa học dùng chung cho Admin (/api/admin) và Giảng viên (/api/instructor).
 * Hai khu vực có cùng cấu trúc đường dẫn API nên component chỉ cần `apiBase`.
 */

/* ── Config ─────────────────────────────────────────────────────── */
// Nền ảnh bìa tự sinh — cùng bảng màu với CourseThumb (nền tối ánh màu, ký hiệu sáng)
export const THUMB_COLORS = Object.fromEntries(Object.entries(THUMB_SWATCHES).map(([k, v]) => [k, v.bg]));
const THUMB_LABELS = { yellow: 'Vàng', indigo: 'Chàm', rose: 'Hồng', green: 'Xanh lá', violet: 'Tím', sky: 'Xanh trời' };
export const LEVELS       = ['BEGINNER','INTERMEDIATE','ADVANCED'];
export const STATUSES     = ['DRAFT','PENDING_REVIEW','PUBLISHED','REJECTED','ARCHIVED'];
export const LEVEL_LABELS = { BEGINNER: 'Cơ bản', INTERMEDIATE: 'Trung cấp', ADVANCED: 'Nâng cao' };

const courseSchema = z.object({
  title:            z.string().min(3, 'Tối thiểu 3 ký tự'),
  slug:             z.string().min(3).regex(/^[a-z0-9-]+$/, 'Chỉ chữ thường, số, dấu gạch ngang'),
  shortDescription: z.string().optional(),
  price:            z.coerce.number().min(0),
  originalPrice:    z.coerce.number().min(0).optional(),
  level:            z.enum(['BEGINNER','INTERMEDIATE','ADVANCED']),
  categoryId:       z.coerce.number().min(1, 'Chọn danh mục'),
  instructorId:     z.string().optional(),
  description:      z.string().max(20000, 'Tối đa 20.000 ký tự').optional(),
  glyph:            z.string().optional(),
  thumb:            z.string().optional(),
  tag:              z.string().optional(),
  thumbnailUrl:     z.string().optional(),
});

/* ── Course thumb badge ─────────────────────────────────────────── */
export const thumbInk = (thumb) => (THUMB_SWATCHES[thumb] ?? THUMB_SWATCHES.indigo).ink;

export function CourseBadge({ glyph, thumb, thumbnailUrl, tag }) {
  const bg = THUMB_COLORS[thumb] ?? THUMB_COLORS.indigo;
  const text = glyph || 'JS';
  return (
    <div className="relative shrink-0">
      {thumbnailUrl ? (
        <img src={thumbnailUrl} alt="" width="48" height="48" loading="lazy" className="w-12 h-12 rounded-sm border border-edge object-cover bg-bg-2" />
      ) : (
      <div className={cn('w-12 h-12 rounded-sm border border-edge grid place-items-center font-mono font-semibold tracking-tight select-none overflow-hidden',
        text.length > 3 ? 'text-[11px]' : 'text-[14px]')}
        style={{ background: bg, color: thumbInk(thumb) }}>
        {text}
      </div>
      )}
      {tag && (
        <span className="absolute -top-1.5 -right-1.5 font-mono text-[11px] font-medium px-1 py-0.5 rounded-sm bg-danger text-danger-ink border border-edge uppercase">
          {tag}
        </span>
      )}
    </div>
  );
}

/* ── Curriculum panel ───────────────────────────────────────────── */
const READ_ONLY_NOTE = {
  PENDING_REVIEW: 'Khóa học đang chờ duyệt: nội dung tạm khóa để quản trị viên duyệt đúng bản bạn đã gửi. Rút yêu cầu duyệt nếu cần sửa.',
  ARCHIVED: 'Khóa học đã lưu trữ: nội dung không sửa được. Bấm Khôi phục để đưa khóa về Nháp rồi sửa.',
};
const WARN_CHIP = 'font-mono text-[11px] font-medium px-1.5 py-px rounded-sm border border-warn/40 bg-warn/10 text-warn uppercase shrink-0';
const ICON_BTN = 'p-1.5 rounded hover:bg-bg-3 text-ink-3 disabled:opacity-30 transition-colors';

/**
 * startAdding: mở sẵn form thêm bài (vừa tạo khóa học xong).
 * courseStatus: giảng viên chỉ xem khi khóa chờ duyệt / lưu trữ (máy chủ cũng chặn: 409).
 */
export function CurriculumPanel({ apiBase, courseId, courseTitle, courseStatus, startAdding = false }) {
  const qc = useQueryClient();
  const readOnly  = apiBase === '/api/instructor' && !!READ_ONLY_NOTE[courseStatus];
  const published = courseStatus === 'PUBLISHED';
  const [addOpen, setAddOpen]       = useState(startAdding && !readOnly);
  const [editLesson, setEditLesson] = useState(null);
  const [openAfterCreate, setOpenAfterCreate] = useState(null); // id bài vừa tạo → mở form sửa để tải video / PDF
  const [quizLesson, setQuizLesson] = useState(null);
  const [exerciseLesson, setExerciseLesson] = useState(null);
  const [dragOver, setDragOver]     = useState(null);
  // Xóa bài: bước 1 xác nhận xóa; nếu bài đã có học viên học (409) → bước 2 đề nghị ẩn bài thay vì xóa
  const [confirmDelete, setConfirmDelete] = useState(null);   // lesson
  const [offerHide, setOfferHide]         = useState(null);   // { lesson, learners }
  const [sectionForm, setSectionForm]     = useState(null);   // { id?: number, title: string } — thêm / đổi tên phần
  const [deleteSection, setDeleteSection] = useState(null);   // section kèm items
  const dragSrc = useRef(null);

  const queryKey = ['course-lessons', apiBase, courseId];
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey,
    queryFn: () => api.get(`${apiBase}/courses/${courseId}/lessons`).then(r => r.data),
    ...LIVE,
  });
  const lessons  = data?.lessons  ?? [];
  const sections = data?.sections ?? [];

  // Bài vừa tạo: đợi danh sách tải lại (có video_key, hls_status…) rồi mở luôn ở chế độ sửa
  useEffect(() => {
    if (!openAfterCreate || !data) return;
    const row = data.lessons.find(l => l.id === openAfterCreate);
    if (row) { setEditLesson(row); setOpenAfterCreate(null); }
  }, [openAfterCreate, data]);

  // Đổi bài học → làm mới cả danh sách khóa (dòng "n bài" trên thẻ khóa học), không chỉ curriculum
  const lessonsChanged = () => {
    qc.invalidateQueries({ queryKey: ['course-lessons', apiBase, courseId] });
    qc.invalidateQueries({ queryKey: [apiBase === '/api/admin' ? 'admin-courses' : 'instructor-courses'] });
  };

  // Có phần thì bài chưa thuộc phần nào gom vào "Bài học khác" ở cuối — đúng thứ tự học viên thấy
  const loose = lessons.filter(l => !sections.some(s => s.id === l.section_id));
  const grouped = sections.length
    ? [
        ...sections.map(s => ({ ...s, items: lessons.filter(l => l.section_id === s.id) })),
        ...(loose.length ? [{ id: null, title: 'Bài học khác', loose: true, items: loose }] : []),
      ]
    : [{ id: null, title: null, items: lessons }];

  const deleteMutation = useMutation({
    mutationFn: (lesson) => api.delete(`${apiBase}/lessons/${lesson.id}`),
    onSuccess: () => { setConfirmDelete(null); toast.success('Đã xóa bài học'); lessonsChanged(); },
    onError: (err, lesson) => {
      setConfirmDelete(null);
      const body = err.response?.data;
      if (err.response?.status === 409 && body?.code === 'LESSON_HAS_LEARNER_DATA') {
        if (body.hidden) toast.info(`Không xóa được: ${body.learners ?? 'đã có'} học viên đã học bài này. Bài đang ẩn với học viên và lịch sử của họ được giữ.`);
        else setOfferHide({ lesson, learners: body.learners });
        return;
      }
      toast.error(apiMessage(err, 'Chưa xóa được bài học. Thử lại sau giây lát.'));
    },
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ lesson, hidden }) => api.put(`${apiBase}/lessons/${lesson.id}/visibility`, { hidden }),
    onSuccess: (_res, { hidden }) => {
      setOfferHide(null);
      toast.success(hidden ? 'Đã ẩn bài học với học viên' : 'Bài học đã hiện với học viên');
      lessonsChanged();
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa đổi được trạng thái hiển thị của bài học. Thử lại sau giây lát.')),
  });

  const reorderMutation = useMutation({
    mutationFn: (items) => api.put(`${apiBase}/lessons/reorder`, items),
    onSuccess: () => lessonsChanged(),
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được thứ tự bài học. Danh sách vẫn theo thứ tự cũ, thử lại sau giây lát.')),
  });

  const sectionMutation = useMutation({
    mutationFn: ({ id, title }) => (id
      ? api.put(`${apiBase}/sections/${id}`, { title })
      : api.post(`${apiBase}/courses/${courseId}/sections`, { title })),
    onSuccess: (_res, { id }) => { setSectionForm(null); toast.success(id ? 'Đã đổi tên phần' : 'Đã thêm phần'); lessonsChanged(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được phần. Tên vẫn còn trong ô, thử lại sau giây lát.')),
  });
  const sectionOrderMutation = useMutation({
    mutationFn: (ids) => api.put(`${apiBase}/courses/${courseId}/sections/reorder`, { ids }),
    onSuccess: () => lessonsChanged(),
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được thứ tự phần. Các phần vẫn theo thứ tự cũ, thử lại sau giây lát.')),
  });
  const deleteSectionMutation = useMutation({
    mutationFn: (section) => api.delete(`${apiBase}/sections/${section.id}`),
    onSuccess: () => { setDeleteSection(null); toast.success('Đã xóa phần. Các bài học bên trong được giữ lại.'); lessonsChanged(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa xóa được phần. Thử lại sau giây lát.')),
  });

  const moveSection = (idx, dir) => {
    const ids = sections.map(s => s.id);
    const swap = idx + dir;
    if (swap < 0 || swap >= ids.length) return;
    [ids[idx], ids[swap]] = [ids[swap], ids[idx]];
    sectionOrderMutation.mutate(ids);
  };

  // Chỉ đổi chỗ với bài kề bên trong cùng nhóm — không nhảy sang phần khác
  const moveLesson = (items, idx, dir) => {
    const lesson = items[idx];
    const other  = items[idx + dir];
    if (!other) return;
    reorderMutation.mutate([
      { id: lesson.id, order_index: other.order_index },
      { id: other.id,  order_index: lesson.order_index },
    ]);
  };

  const handleDrop = (sectionItems, srcIdx, dstIdx) => {
    setDragOver(null);
    dragSrc.current = null;
    if (srcIdx === null || srcIdx === dstIdx) return;
    const newOrder = [...sectionItems];
    const [moved] = newOrder.splice(srcIdx, 1);
    newOrder.splice(dstIdx, 0, moved);
    const sortedIndices = [...sectionItems].map(l => l.order_index).sort((a, b) => a - b);
    const updates = newOrder.map((l, i) => ({ id: l.id, order_index: sortedIndices[i] }));
    reorderMutation.mutate(updates);
  };

  const sectionInput = sectionForm && (
    <form
      onSubmit={(e) => { e.preventDefault(); if (sectionForm.title.trim()) sectionMutation.mutate(sectionForm); }}
      className="flex flex-1 items-center gap-2">
      <input value={sectionForm.title} onChange={e => setSectionForm(f => ({ ...f, title: e.target.value }))}
        aria-label="Tên phần" placeholder="vd: Phần 1 — Nền tảng" maxLength={255} autoFocus className={cn(inputCls(), 'h-8 text-[13px]')} />
      <Button size="sm" type="submit" disabled={!sectionForm.title.trim() || sectionMutation.isPending}>Lưu</Button>
      <Button size="sm" type="button" variant="ghost" onClick={() => setSectionForm(null)}>Hủy</Button>
    </form>
  );

  return (
    <div className="mt-4">
      {/* Curriculum header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
          Nội dung bài học · {courseTitle}
        </p>
        {!readOnly && (
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setSectionForm({ title: '' })}
              className="flex items-center gap-1.5 font-mono text-[11px] text-accent hover:underline">
              <Plus className="w-3 h-3" aria-hidden="true" /> Phần
            </button>
            <button type="button" onClick={() => setAddOpen(v => !v)}
              className="flex items-center gap-1.5 font-mono text-[11px] text-accent hover:underline">
              <Plus className="w-3 h-3" aria-hidden="true" /> Bài học
            </button>
          </div>
        )}
      </div>

      {readOnly && (
        <p className="mb-3 px-3 py-2 rounded-lg border border-edge bg-bg-1 text-[12px] text-ink-2">{READ_ONLY_NOTE[courseStatus]}</p>
      )}
      {!readOnly && published && (
        <p className="mb-3 text-[12px] text-ink-3">
          Khóa đang bán: bài mới được tạo ở trạng thái ẩn. Soạn xong thì bấm "Hiện với học viên"; học viên đã mua sẽ được báo có bài mới.
        </p>
      )}

      {!readOnly && sectionForm && !sectionForm.id && (
        <div className="mb-3 flex items-center px-4 py-3 bg-bg-2 border border-edge rounded-lg">{sectionInput}</div>
      )}

      {/* Add lesson form */}
      {addOpen && !readOnly && (
        <LessonForm
          apiBase={apiBase} courseId={courseId} sections={sections} defaultSectionId={sections.at(-1)?.id ?? ''}
          onCancel={() => setAddOpen(false)}
          onSaved={(created) => { setAddOpen(false); setOpenAfterCreate(created.id); lessonsChanged(); }}
        />
      )}

      {/* Edit lesson form */}
      {editLesson && !readOnly && (
        <LessonForm
          key={editLesson.id}
          apiBase={apiBase} courseId={courseId} sections={sections} initial={editLesson}
          onCancel={() => setEditLesson(null)}
          onSaved={() => { setEditLesson(null); lessonsChanged(); }}
        />
      )}

      {isLoading && <p className="font-mono text-[12px] text-ink-3 py-2">Đang tải…</p>}
      {isError && <QueryError message="Không tải được danh sách bài học." onRetry={refetch} className="mb-3" />}

      {/* Sections */}
      {data && (
        <div className="border border-edge rounded-lg overflow-hidden bg-bg">
          {grouped.map((section, sIdx) => (
            <div key={section.id ?? 'loose'}>
              {section.title && (
                <div className="flex items-center gap-2 px-4 py-2.5 bg-bg-2 border-b border-line">
                  {sectionForm?.id && sectionForm.id === section.id ? sectionInput : (
                    <>
                      <span className={cn('text-[13px] font-semibold', section.loose ? 'text-ink-2' : 'text-ink')}>{section.title}</span>
                      <span className="font-mono text-[11px] text-ink-3 ml-auto">{section.items.length} bài</span>
                      {!readOnly && !section.loose && (
                        <div className="flex items-center gap-0.5">
                          <button type="button" onClick={() => moveSection(sIdx, -1)} disabled={sIdx === 0 || sectionOrderMutation.isPending}
                            aria-label={`Chuyển phần "${section.title}" lên trên`} title="Lên trên" className={ICON_BTN}>
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => moveSection(sIdx, 1)} disabled={sIdx === sections.length - 1 || sectionOrderMutation.isPending}
                            aria-label={`Chuyển phần "${section.title}" xuống dưới`} title="Xuống dưới" className={ICON_BTN}>
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => setSectionForm({ id: section.id, title: section.title })}
                            aria-label={`Đổi tên phần "${section.title}"`} title="Đổi tên" className={ICON_BTN}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => setDeleteSection(section)}
                            aria-label={`Xóa phần "${section.title}"`} title="Xóa phần"
                            className="p-1.5 rounded hover:bg-danger/10 text-ink-3 hover:text-danger">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              {section.items.map((l, idx) => (
                <div key={l.id}
                  draggable={!readOnly}
                  onDragStart={() => { dragSrc.current = idx; }}
                  onDragOver={(e) => { if (readOnly) return; e.preventDefault(); setDragOver(`${sIdx}-${idx}`); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={() => { if (!readOnly) handleDrop(section.items, dragSrc.current, idx); }}
                  onDragEnd={() => { setDragOver(null); dragSrc.current = null; }}
                  className={cn(
                    'flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-1 sm:gap-3 px-3 sm:px-4 py-2.5 border-b border-line last:border-0 transition-colors group',
                    dragOver === `${sIdx}-${idx}` ? 'bg-accent/10 border-accent/30' : 'hover:bg-bg-2',
                  )}>
                  {!readOnly && <GripVertical className="w-3.5 h-3.5 text-ink-3 cursor-grab active:cursor-grabbing shrink-0" />}
                  <span className="font-mono text-[11px] text-ink-3 w-5 shrink-0">
                    {String(l.order_index).padStart(2, '0')}
                  </span>
                  {/* min-w-0: thiếu thì ở màn hẹp tên bài bị ép về 0 px bởi các nhãn và nút bên phải */}
                  <span className={cn('flex-1 min-w-0 text-[13px] truncate',
                    l.hidden_at ? 'text-ink-3 line-through decoration-ink-3/60' : l.is_preview ? 'text-accent' : 'text-ink')}>
                    {l.title}
                  </span>
                  {l.hidden_at && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium px-1.5 py-px rounded-sm border border-edge bg-bg-3 text-ink-2 uppercase shrink-0"
                      title="Học viên không thấy bài này; tiến độ, quiz, bài nộp và thảo luận cũ vẫn được giữ">
                      <EyeOff className="w-3 h-3" aria-hidden="true" /> Đã ẩn
                    </span>
                  )}
                  {!l.has_content && !l.video_not_ready && (
                    <span className={WARN_CHIP} title="Chưa có nội dung, video, tài liệu, quiz hay bài tập: chưa gửi duyệt / hiện với học viên được">
                      Chưa có nội dung
                    </span>
                  )}
                  {!!l.video_not_ready && (
                    <span className={WARN_CHIP} title="Video đang mã hóa hoặc mã hóa lỗi: học viên chưa xem được">
                      Video chưa sẵn sàng
                    </span>
                  )}
                  {!!l.is_preview && (
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-accent text-accent-ink ring-1 ring-inset ring-accent/30 uppercase shrink-0">
                      Xem thử
                    </span>
                  )}
                  {l.video_key && (
                    <span className="font-mono text-[11px] font-medium px-1.5 py-px rounded-sm border border-edge bg-bg-1 text-ink-2 uppercase shrink-0" title="Video lưu trên storage">
                      Video
                    </span>
                  )}
                  {l.attachment_key && (
                    <span className="font-mono text-[11px] font-medium px-1.5 py-px rounded-sm border border-edge bg-bg-1 text-ink-2 uppercase shrink-0" title={l.attachment_name ?? 'PDF'}>
                      PDF
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-ink-3 shrink-0">{l.duration_minutes}m</span>
                  {!readOnly && l.hidden_at && published && (
                    <button type="button"
                      onClick={() => visibilityMutation.mutate({ lesson: l, hidden: false })}
                      disabled={visibilityMutation.isPending}
                      className="shrink-0 px-2 py-1 rounded-md border border-accent text-accent text-[11px] font-medium hover:bg-accent/10 disabled:opacity-50">
                      Hiện với học viên
                    </button>
                  )}
                  <div className="flex items-center gap-0.5 shrink-0 max-sm:w-full max-sm:justify-end lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity">
                    <Link to={`/learn/${courseId}/${l.id}`} target="_blank" rel="noopener"
                      title="Xem như học viên" aria-label={`Xem bài "${l.title}" như học viên`}
                      className="p-1.5 rounded hover:bg-bg-3 text-ink-3 hover:text-ink transition-colors">
                      <PlayCircle className="w-3.5 h-3.5" />
                    </Link>
                    {!readOnly && (
                      <>
                        <button onClick={() => moveLesson(section.items, idx, -1)} disabled={idx === 0} title="Lên trên" aria-label="Chuyển bài học lên trên" className={ICON_BTN}>
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => moveLesson(section.items, idx, 1)} disabled={idx === section.items.length - 1} title="Xuống dưới" aria-label="Chuyển bài học xuống dưới" className={ICON_BTN}>
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setEditLesson(l)} title="Sửa bài học" aria-label="Sửa bài học" className={ICON_BTN}>
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setQuizLesson(l)} title="Quiz của bài học" aria-label={`Quiz của bài "${l.title}"`}
                          className="p-1.5 rounded hover:bg-bg-3 text-ink-3 hover:text-accent transition-colors">
                          <ListChecks className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setExerciseLesson(l)} title="Bài tập lập trình" aria-label={`Bài tập lập trình của bài "${l.title}"`}
                          className="p-1.5 rounded hover:bg-bg-3 text-ink-3 hover:text-accent transition-colors">
                          <Code2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => visibilityMutation.mutate({ lesson: l, hidden: !l.hidden_at })}
                          disabled={visibilityMutation.isPending}
                          title={l.hidden_at ? 'Hiện với học viên' : 'Ẩn với học viên'}
                          aria-label={l.hidden_at ? `Hiện bài học "${l.title}" với học viên` : `Ẩn bài học "${l.title}"`}
                          className="p-1.5 rounded hover:bg-bg-3 text-ink-3 hover:text-ink disabled:opacity-40 transition-colors">
                          {l.hidden_at ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => setConfirmDelete(l)}
                          title="Xóa bài học" aria-label={`Xóa bài học "${l.title}"`}
                          className="p-1 rounded hover:bg-danger/10 text-ink-3 hover:text-danger transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
              {section.items.length === 0 && section.title && (
                <p className="px-4 py-3 text-[11px] text-ink-3">Chưa có bài học trong phần này</p>
              )}
            </div>
          ))}

          {lessons.length === 0 && !sections.length && (
            <p className="px-4 py-4 text-[12px] text-ink-3">Chưa có bài học</p>
          )}
        </div>
      )}

      {exerciseLesson && (
        <ExerciseEditorModal apiBase={apiBase} lesson={exerciseLesson} onClose={() => { setExerciseLesson(null); lessonsChanged(); }} />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Xóa bài học?"
          confirmLabel="Xóa vĩnh viễn"
          destructive
          pending={deleteMutation.isPending}
          onClose={() => setConfirmDelete(null)}
          onConfirm={() => deleteMutation.mutate(confirmDelete)}>
          <p>
            <b className="text-ink">"{confirmDelete.title}"</b> cùng video, tài liệu, quiz và bài tập của nó sẽ bị xóa vĩnh viễn.
          </p>
          <p className="mt-2">Nếu đã có học viên học bài này, hệ thống sẽ không xóa mà đề nghị ẩn bài để giữ lịch sử của họ.</p>
        </ConfirmDialog>
      )}

      {deleteSection && (
        <ConfirmDialog
          title="Xóa phần?"
          confirmLabel="Xóa phần"
          destructive
          pending={deleteSectionMutation.isPending}
          onClose={() => setDeleteSection(null)}
          onConfirm={() => deleteSectionMutation.mutate(deleteSection)}>
          <p>Chỉ phần <b className="text-ink">"{deleteSection.title}"</b> bị xóa.</p>
          <p className="mt-2">
            {deleteSection.items.length
              ? `${deleteSection.items.length} bài học bên trong được giữ nguyên và chuyển xuống nhóm "Bài học khác".`
              : 'Phần này chưa có bài học nào.'}
          </p>
        </ConfirmDialog>
      )}

      {offerHide && (
        <ConfirmDialog
          title="Ẩn bài thay vì xóa?"
          confirmLabel="Ẩn bài học"
          pending={visibilityMutation.isPending}
          onClose={() => setOfferHide(null)}
          onConfirm={() => visibilityMutation.mutate({ lesson: offerHide.lesson, hidden: true })}>
          <p>
            <b className="text-ink">{offerHide.learners} học viên</b> đã học <b className="text-ink">"{offerHide.lesson.title}"</b>{' '}
            (tiến độ, quiz, bài nộp hoặc thảo luận) nên không xóa được.
          </p>
          <p className="mt-2">
            Ẩn bài: học viên không thấy bài này nữa và nó không tính vào tiến độ khóa học. Lịch sử của họ vẫn được giữ,
            bạn có thể hiện lại bất cứ lúc nào.
          </p>
        </ConfirmDialog>
      )}

      {quizLesson && (
        <QuizEditorModal
          apiBase={apiBase}
          lesson={quizLesson}
          onClose={() => { setQuizLesson(null); lessonsChanged(); }}
        />
      )}
    </div>
  );
}

/* ── Lesson inline form ─────────────────────────────────────────── */
function LessonForm({ apiBase, courseId, sections, initial, defaultSectionId = '', onCancel, onSaved }) {
  const [title,     setTitle]     = useState(initial?.title          ?? '');
  const [duration,  setDuration]  = useState(initial?.duration_minutes ?? 0);
  const [sectionId, setSectionId] = useState(initial ? (initial.section_id ?? '') : defaultSectionId);
  const [isPreview, setIsPreview] = useState(!!initial?.is_preview);
  const [content,   setContent]   = useState(initial?.content        ?? '');
  const [saving,    setSaving]    = useState(false);

  const save = async () => {
    if (!title.trim()) { toast.error('Nhập tên bài học trước khi lưu'); return; }
    setSaving(true);
    try {
      const payload = { title, durationMinutes: +duration, sectionId: sectionId || null, isPreview, content };
      if (initial) {
        await api.put(`${apiBase}/lessons/${initial.id}`, payload);
        toast.success('Đã cập nhật bài học');
        onSaved();
      } else {
        const { data } = await api.post(`${apiBase}/courses/${courseId}/lessons`, payload);
        toast.success(data.hidden
          ? 'Đã thêm bài học (đang ẩn với học viên). Tải video / tài liệu lên ngay bên dưới.'
          : 'Đã thêm bài học. Tải video / tài liệu lên ngay bên dưới.');
        onSaved(data);
      }
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa lưu được bài học. Nội dung vẫn còn trong form — thử lại.'));
    } finally { setSaving(false); }
  };

  return (
    <div className="mb-3 px-4 py-3 bg-bg-2 border border-edge rounded-lg">
    <div className="flex flex-wrap gap-3 items-end">
      <div className="flex-1 min-w-[180px]">
        <label htmlFor="lesson-title" className="field-label">Tên bài học *</label>
        <input id="lesson-title" value={title} onChange={e => setTitle(e.target.value)}
          className={inputCls()} placeholder="Tên bài học" />
      </div>
      <div className="w-[70px]">
        <label htmlFor="lesson-minutes" className="field-label">Phút</label>
        <input id="lesson-minutes" type="number" value={duration} onChange={e => setDuration(e.target.value)}
          className={inputCls()} />
      </div>
      {sections.length > 0 && (
        <div className="w-[140px]">
          <label htmlFor="lesson-section" className="field-label">Phần</label>
          <select id="lesson-section" value={sectionId} onChange={e => setSectionId(e.target.value)} className={inputCls()}>
            <option value="">Bài học khác (không thuộc phần nào)</option>
            {sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </div>
      )}
      <label className="flex items-center gap-1.5 text-[12px] text-ink-2 cursor-pointer mb-0.5">
        <input type="checkbox" checked={isPreview} onChange={e => setIsPreview(e.target.checked)}
          className="accent-accent" /> Cho xem thử miễn phí
      </label>
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={saving}>{saving ? '...' : 'Lưu'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Hủy</Button>
      </div>
    </div>

    <LessonContentEditor apiBase={apiBase} lesson={initial} value={content} onChange={setContent}
      title={title} onTitleChange={setTitle} />

    {initial ? (
      <div className="grid sm:grid-cols-2 gap-3 mt-3 pt-3 border-t border-line">
        <MediaField apiBase={apiBase} courseId={courseId} lesson={initial} kind="video" />
        <MediaField apiBase={apiBase} courseId={courseId} lesson={initial} kind="attachment" />
      </div>
    ) : (
      <p className="mt-2 text-[11px] text-ink-3">Lưu bài học rồi tải video / tài liệu PDF lên: form tự chuyển sang chế độ sửa.</p>
    )}
    </div>
  );
}

/* ── Upload video / PDF lên object storage (presigned PUT) ──────── */
const MEDIA_CFG = {
  video: {
    label: 'Video bài giảng', accept: 'video/mp4,video/webm', maxMB: 1024,
    hint: 'MP4 / WebM — lưu private, tự mã hóa HLS AES-128 sau khi tải lên. Đây là cách duy nhất để gắn video vào bài học.',
  },
  attachment: {
    label: 'Tài liệu PDF', accept: 'application/pdf', maxMB: 50,
    hint: 'PDF — chỉ học viên đã mua mở được.',
  },
};

function MediaField({ apiBase, courseId, lesson, kind }) {
  const qc  = useQueryClient();
  const cfg = MEDIA_CFG[kind];
  const inputRef = useRef(null);
  const [current, setCurrent]   = useState(kind === 'video' ? lesson.video_key : lesson.attachment_key);
  const [name, setName]         = useState(kind === 'video' ? null : lesson.attachment_name);
  const [progress, setProgress] = useState(null); // null = không upload; 0..100
  const busy = progress !== null;

  const refresh = () => qc.invalidateQueries({ queryKey: ['course-lessons', apiBase, courseId] });

  const upload = async (file) => {
    if (!file) return;
    if (file.size > cfg.maxMB * 1024 * 1024) { toast.error(`File quá lớn — ${cfg.label.toLowerCase()} tối đa ${cfg.maxMB} MB`); return; }
    setProgress(0);
    try {
      const { data: slot } = await api.post(`${apiBase}/lessons/${lesson.id}/uploads`, {
        kind, contentType: file.type, size: file.size,
      });
      // axios thuần: KHÔNG gửi Authorization — header lạ làm sai chữ ký presigned URL
      await axios.put(slot.uploadUrl, file, {
        headers: slot.headers,
        onUploadProgress: (e) => setProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      });
      await api.put(`${apiBase}/lessons/${lesson.id}/media`, { kind, key: slot.key, filename: file.name });
      setCurrent(slot.key);
      setName(file.name);
      toast.success(`Đã tải lên ${cfg.label.toLowerCase()}`);
      refresh();
    } catch (err) {
      toast.error(apiMessage(err, `Chưa tải lên được ${cfg.label.toLowerCase()}. Kiểm tra kết nối rồi chọn lại file.`));
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = async () => {
    if (!(await askConfirm({ title: `Gỡ ${cfg.label.toLowerCase()}?`, body: 'Học viên sẽ không mở được file này trong bài học nữa.', confirmLabel: 'Gỡ khỏi bài học' }))) return;
    try {
      await api.delete(`${apiBase}/lessons/${lesson.id}/media/${kind}`);
      setCurrent(null); setName(null);
      toast.success(`Đã gỡ ${cfg.label.toLowerCase()}`);
      refresh();
    } catch (err) { toast.error(apiMessage(err, `Chưa gỡ được ${cfg.label.toLowerCase()}. Thử lại sau giây lát.`)); }
  };

  return (
    <div className="p-3 rounded-lg border border-edge bg-bg">
      <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-1.5">{cfg.label}</p>
      {current ? (
        <p className="text-[12px] text-success truncate mb-2" title={name ?? current}>
          ✓ {name ?? current.split('/').pop()}
        </p>
      ) : (
        <p className="text-[12px] text-ink-3 mb-2">Chưa có file</p>
      )}

      {busy ? (
        <div>
          <div className="h-1.5 rounded-full bg-bg-3 overflow-hidden">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <p className="font-mono text-[11px] text-ink-3 mt-1">Đang tải lên… {progress}%</p>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <input ref={inputRef} type="file" accept={cfg.accept} className="hidden"
            onChange={(e) => upload(e.target.files?.[0])} />
          <button type="button" onClick={() => inputRef.current?.click()}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-accent text-accent text-[11px] font-medium hover:bg-accent/10">
            <Upload className="w-3 h-3" /> {current ? 'Thay file' : 'Chọn file'}
          </button>
          {current && (
            <button type="button" onClick={remove}
              className="px-2.5 py-1 rounded-md text-[11px] text-ink-3 hover:text-danger hover:bg-danger/10">
              Gỡ
            </button>
          )}
        </div>
      )}
      {kind === 'video' && current && !busy && (
        <HlsStatus apiBase={apiBase} courseId={courseId} lessonId={lesson.id} />
      )}
      <p className="font-mono text-[11px] text-ink-3 mt-2 leading-snug">{cfg.hint}</p>
    </div>
  );
}

const HLS_LABEL = {
  PROCESSING: { text: 'Đang mã hóa video… học viên chưa xem được cho tới khi xong', cls: 'text-ink-3' },
  READY:      { text: 'Đã mã hóa HLS AES-128, học viên xem được', cls: 'text-success' },
  FAILED:     { text: 'Mã hóa video lỗi: học viên chưa xem được. Mã hóa lại hoặc tải file khác', cls: 'text-danger' },
  NONE:       { text: 'Chưa mã hóa: học viên chưa xem được', cls: 'text-ink-3' },
};

/** Trạng thái mã hóa video — dùng chung cache danh sách bài học, tự hỏi lại mỗi 4 s khi đang xử lý. */
function HlsStatus({ apiBase, courseId, lessonId }) {
  const qc = useQueryClient();
  const queryKey = ['course-lessons', apiBase, courseId];
  const { data } = useQuery({
    queryKey,
    queryFn: () => api.get(`${apiBase}/courses/${courseId}/lessons`).then(r => r.data),
    refetchInterval: (q) => (q.state.data?.lessons?.find(l => l.id === lessonId)?.hls_status === 'PROCESSING' ? 4000 : false),
  });
  const row = data?.lessons?.find(l => l.id === lessonId);
  const status = row?.hls_status ?? 'NONE';
  const label = HLS_LABEL[status] ?? HLS_LABEL.NONE;

  const retry = async () => {
    try {
      await api.post(`${apiBase}/lessons/${lessonId}/hls`);
      qc.invalidateQueries({ queryKey });
    } catch (err) { toast.error(apiMessage(err, 'Chưa khởi động lại được việc mã hóa video. Thử lại sau giây lát.')); }
  };

  return (
    <div className="mt-2 flex items-center gap-2 font-mono text-[11px]">
      {status === 'PROCESSING' && <Loader2 className="w-3 h-3 animate-spin text-ink-3" />}
      <span className={label.cls} title={status === 'FAILED' ? row?.hls_error ?? '' : undefined}>{label.text}</span>
      {(status === 'FAILED' || status === 'NONE') && (
        <button type="button" onClick={retry} className="text-accent hover:underline">Mã hóa lại</button>
      )}
    </div>
  );
}

/* ── Course form modal ──────────────────────────────────────────── */
const THUMB_MODES = [
  { key: 'default', label: 'Mặc định', icon: ImageIcon },
  { key: 'url',     label: 'Link URL',  icon: Link2    },
  { key: 'upload',  label: 'Tải lên',  icon: Upload   },
];

/**
 * variant='instructor': ẩn trường do admin quyết định (giảng viên, tag);
 * khóa học đã xuất bản thì khóa tên / slug / giá / danh mục (BE cũng chặn).
 * Trạng thái không sửa ở đây: admin đổi ở cột Trạng thái hoặc Duyệt / Từ chối.
 * Sửa: đọc lại khóa từ API — danh sách không có mô tả, giá gốc, ảnh bìa… nên form sẽ trống các trường đó.
 * onSaved({ mode, id })
 */
export function CourseModal(props) {
  const { apiBase, mode, initial, onClose } = props;
  const editing = mode === 'edit' && !!initial?.id;
  const { data, isError, refetch } = useQuery({
    queryKey: ['course-edit', apiBase, initial?.id],
    queryFn: () => api.get(`${apiBase}/courses/${initial.id}`).then(r => r.data.course),
    enabled: editing,
    staleTime: 0,
    gcTime: 0,
  });
  if (editing && !data) {
    return (
      <Dialog onClose={onClose} aria-label="Đang tải khóa học" className="max-w-[420px] p-5">
        {isError
          ? <QueryError message="Không tải được thông tin khóa học." onRetry={refetch} className="border-0 p-2" />
          : <p className="font-mono text-[12px] text-ink-3">Đang tải thông tin khóa học…</p>}
        <div className="mt-4 flex justify-end"><Button variant="ghost" size="sm" onClick={onClose}>Đóng</Button></div>
      </Dialog>
    );
  }
  return <CourseForm {...props} initial={editing ? { ...initial, ...data } : initial} />;
}

function CourseForm({ apiBase, variant = 'admin', mode, initial, categories, onClose, onSaved }) {
  const isAdmin = variant === 'admin';
  const locked  = !isAdmin && initial?.status === 'PUBLISHED';
  const [preview, setPreview] = useState(false); // mô tả: soạn / xem trước
  const { data: instructorData, isError: instructorsError } = useQuery({
    queryKey: ['admin-instructors'],
    queryFn: () => api.get('/api/admin/instructors').then(r => r.data.instructors),
    enabled: isAdmin,
    staleTime: 60_000,
  });
  const instructors = instructorData ?? [];
  const { register, handleSubmit, setValue, watch, formState: { errors, isSubmitting, isDirty } } = useForm({
    resolver: zodResolver(courseSchema),
    defaultValues: mode === 'edit' && initial ? {
      title: initial.title, slug: initial.slug,
      shortDescription: initial.short_description ?? '',
      price: initial.price, originalPrice: initial.original_price ?? 0,
      level: initial.level, categoryId: initial.categoryId ?? initial.category_id,
      instructorId: initial.instructor_id ? String(initial.instructor_id) : '',
      description: initial.description ?? '',
      glyph: initial.glyph ?? '', thumb: initial.thumb ?? 'yellow',
      tag: initial.tag ?? '',
      thumbnailUrl: initial.thumbnail_url ?? '',
    } : { level: 'BEGINNER', thumb: 'yellow', price: 0, thumbnailUrl: '', instructorId: '', description: '' },
  });

  // Determine initial thumb mode when editing
  const initMode = mode === 'edit' && initial?.thumbnail_url
    ? (initial.thumbnail_url.startsWith('blob:') ? 'upload' : 'url')
    : 'default';
  const [thumbMode,    setThumbMode]    = useState(initMode);
  const [uploadPreview, setUploadPreview] = useState(initial?.thumbnail_url ?? null);
  const [uploading,    setUploading]    = useState(false);
  const fileInputRef = useRef(null);

  const autoSlug = (t) =>
    t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9\s-]/g,'').trim().replace(/\s+/g,'-');

  const handleThumbModeChange = (next) => {
    setThumbMode(next);
    if (next === 'default') {
      setValue('thumbnailUrl', '');
      setUploadPreview(null);
    }
    if (next === 'url') {
      setUploadPreview(null);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Local preview immediately
    const localUrl = URL.createObjectURL(file);
    setUploadPreview(localUrl);
    setValue('thumbnailUrl', ''); // clear until upload completes

    setUploading(true);
    try {
      const form = new FormData();
      form.append('image', file);
      const { data } = await api.post(`${apiBase}/upload/image`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setValue('thumbnailUrl', data.url);
      setUploadPreview(data.url);
      URL.revokeObjectURL(localUrl);
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa tải ảnh bìa lên được. Thử lại hoặc dán link ảnh.'));
      setUploadPreview(null);
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = async (values) => {
    if (thumbMode === 'upload' && uploading) {
      toast.error('Ảnh bìa đang tải lên — đợi xong rồi lưu lại.');
      return;
    }
    // Clear thumbnailUrl when using default glyph/color mode
    const { instructorId, ...rest } = values;
    const payload = {
      ...rest,
      thumbnailUrl: thumbMode === 'default' ? null : (values.thumbnailUrl || null),
    };
    // Chỉ gửi giảng viên khi đổi: khóa cũ chỉ có tên (chưa gắn tài khoản) không bị xóa mất tên
    const chosen = instructorId ? Number(instructorId) : null;
    if (isAdmin && chosen !== (initial?.instructor_id ?? null)) payload.instructorId = chosen;
    try {
      if (mode === 'create') {
        const { data } = await api.post(`${apiBase}/courses`, payload);
        toast.success(isAdmin ? 'Đã tạo khóa học' : 'Đã tạo khóa học. Thêm bài học đầu tiên ngay bên dưới.');
        onSaved({ mode, id: data.id });
      } else {
        await api.put(`${apiBase}/courses/${initial.id}`, payload);
        toast.success('Đã cập nhật khóa học');
        onSaved({ mode, id: initial.id });
      }
    } catch (err) {
      toast.error(apiMessage(err, 'Chưa lưu được khóa học. Thử lại sau giây lát.'));
    }
  };

  const thumbVal     = watch('thumb') ?? 'yellow';
  const glyphVal     = watch('glyph') ?? '';
  const thumbUrlVal  = watch('thumbnailUrl') ?? '';
  const previewImg   = thumbMode === 'upload' ? uploadPreview : (thumbMode === 'url' ? thumbUrlVal : null);

  return (
    <Dialog onClose={onClose} dismiss="none" onCancel={confirmDiscard(isDirty)} aria-labelledby="course-modal-title"
      className="max-w-[660px] max-h-[90dvh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line sticky top-0 bg-bg z-10">
          <h2 id="course-modal-title" className="font-display font-semibold text-[16px] text-ink">
            {mode === 'create' ? 'Tạo khóa học mới' : 'Chỉnh sửa khóa học'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1.5 rounded hover:bg-bg-2 text-ink-3 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="p-5">
          {/* ── Thumbnail section ── */}
          <div className="mb-6 p-4 bg-bg-2 rounded-xl">
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-3">Ảnh bìa</p>

            {/* Mode tabs */}
            <div className="flex gap-1 mb-4">
              {THUMB_MODES.map(({ key, label, icon: Icon }) => (
                <button
                  key={key} type="button"
                  onClick={() => handleThumbModeChange(key)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors',
                    thumbMode === key
                      ? 'bg-accent text-accent-ink press border border-edge'
                      : 'bg-bg border border-edge text-ink-2 hover:bg-bg-3',
                  )}>
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Preview + controls */}
            <div className="flex items-start gap-4">
              {/* Preview box */}
              <div className="shrink-0 w-[120px]">
                {previewImg ? (
                  <div className="aspect-video rounded-lg overflow-hidden bg-bg-3 border border-edge">
                    <img src={previewImg} className="w-full h-full object-cover" alt="preview" />
                  </div>
                ) : (
                  <div className="aspect-video rounded-sm border border-edge grid place-items-center font-mono font-semibold text-[24px]"
                    style={{ background: THUMB_COLORS[thumbVal] ?? THUMB_COLORS.indigo, color: thumbInk(thumbVal) }}>
                    {glyphVal || 'JS'}
                  </div>
                )}
              </div>

              {/* Controls */}
              <div className="flex-1">
                {thumbMode === 'default' && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Glyph (vd: JS, Rx, TS)">
                      <input {...register('glyph')} className={inputCls()} placeholder="JS" />
                    </Field>
                    <Field label="Màu nền">
                      <select {...register('thumb')} className={inputCls()}>
                        {Object.keys(THUMB_COLORS).map(t => <option key={t} value={t}>{THUMB_LABELS[t] ?? t}</option>)}
                      </select>
                    </Field>
                  </div>
                )}

                {thumbMode === 'url' && (
                  <Field label="Đường dẫn ảnh (https://...)">
                    <input
                      {...register('thumbnailUrl')}
                      className={inputCls()}
                      placeholder="https://example.com/image.jpg"
                    />
                  </Field>
                )}

                {thumbMode === 'upload' && (
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className={cn(
                        'flex items-center gap-2 px-4 py-2.5 rounded-sm border border-edge text-[13px] font-semibold transition-colors',
                        uploading
                          ? 'bg-bg-2 text-ink-3 cursor-wait'
                          : 'press bg-bg-1 text-ink hover:bg-bg-2',
                      )}>
                      <Upload className="w-4 h-4" />
                      {uploading ? 'Đang tải lên…' : uploadPreview ? 'Chọn ảnh khác' : 'Chọn ảnh từ thiết bị'}
                    </button>
                    <p className="text-[11px] text-ink-3 mt-2">JPG, PNG, WebP — tối đa 5 MB</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {locked && (
              <p className="col-span-2 text-[11px] text-accent ring-1 ring-inset ring-accent/25 bg-accent/10 rounded-lg px-3 py-2">
                Khóa học đã xuất bản — không thể đổi tên, slug, giá, danh mục. Liên hệ quản trị viên nếu cần.
              </p>
            )}

            <Field label="Tên khóa học *" error={errors.title?.message} className="col-span-2">
              <input {...register('title', {
                onChange: e => { if (mode === 'create') setValue('slug', autoSlug(e.target.value)); }
              })} readOnly={locked} className={cn(inputCls(errors.title), locked && LOCKED_CLS)} placeholder="JavaScript: The Hard Parts" />
            </Field>

            <Field label="Slug *" error={errors.slug?.message}>
              <input {...register('slug')} readOnly={locked} className={cn(inputCls(errors.slug), locked && LOCKED_CLS)} placeholder="javascript-the-hard-parts" />
            </Field>

            {isAdmin && (
              <Field label="Tag">
                <input {...register('tag')} className={inputCls()} placeholder="vd: Mới cập nhật" />
              </Field>
            )}

            <Field label="Giá (VND) *" error={errors.price?.message}>
              <input type="number" {...register('price')} readOnly={locked} className={cn(inputCls(errors.price), locked && LOCKED_CLS)} />
            </Field>

            <Field label="Giá gốc (VND)">
              <input type="number" {...register('originalPrice')} readOnly={locked} className={cn(inputCls(), locked && LOCKED_CLS)} />
            </Field>

            <Field label="Danh mục *" error={errors.categoryId?.message}>
              {/* select bị disabled sẽ mất giá trị khi submit → chỉ chặn tương tác */}
              <select {...register('categoryId')} tabIndex={locked ? -1 : undefined} aria-disabled={locked}
                className={cn(inputCls(errors.categoryId), locked && cn(LOCKED_CLS, 'pointer-events-none'))}>
                <option value="">-- Chọn danh mục --</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>

            <Field label="Cấp độ *" error={errors.level?.message}>
              <select {...register('level')} className={inputCls(errors.level)}>
                {LEVELS.map(l => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
              </select>
            </Field>

            {isAdmin && (
              <>
                <Field label="Giảng viên" className="col-span-2"
                  error={instructorsError ? 'Không tải được danh sách giảng viên, đóng form rồi mở lại.' : undefined}>
                  <select {...register('instructorId')} className={inputCls()}>
                    {!initial?.instructor_id && (
                      <option value="">{initial?.instructor_name ? `Chưa gắn tài khoản (đang ghi: ${initial.instructor_name})` : 'Chưa gán giảng viên'}</option>
                    )}
                    {initial?.instructor_id && !instructors.some(i => i.id === initial.instructor_id) && (
                      <option value={String(initial.instructor_id)}>{initial.instructor_name ?? `#${initial.instructor_id}`}</option>
                    )}
                    {instructors.map(i => (
                      <option key={i.id} value={String(i.id)}>{i.name} · {i.email}{i.status === 'LOCKED' ? ' (đã khóa)' : ''}</option>
                    ))}
                  </select>
                </Field>
              </>
            )}

            <Field label="Mô tả ngắn" className="col-span-2">
              <textarea {...register('shortDescription')} rows={2} className={cn(inputCls(), 'resize-none')}
                placeholder="Một câu nói rõ học xong khóa này làm được gì…" />
            </Field>

            <div className="col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="course-description" className="field-label">Mô tả chi tiết (Markdown)</label>
                <div className="flex gap-1 mb-1.5" role="group" aria-label="Chế độ mô tả">
                  {[[false, 'Soạn'], [true, 'Xem trước']].map(([value, label]) => (
                    <button key={label} type="button" onClick={() => setPreview(value)} aria-pressed={preview === value}
                      className={cn('px-2 py-0.5 rounded text-[11px] font-medium',
                        preview === value ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-bg-2')}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {preview ? (
                <div className="min-h-[140px] max-h-[320px] overflow-y-auto rounded-sm border border-edge bg-bg-1 px-3 py-2 text-[14px]">
                  {watch('description')?.trim()
                    ? <RichContent content={watch('description')} />
                    : <p className="text-[13px] text-ink-3">Chưa có mô tả.</p>}
                </div>
              ) : (
                <textarea id="course-description" {...register('description')} rows={7} className={cn(inputCls(errors.description), 'resize-y font-mono text-[13px]')}
                  placeholder={'## Khóa học này dành cho ai\n…\n\n## Bạn sẽ làm được gì\n- …'} />
              )}
              {errors.description && <p className="mt-1 text-[12px] text-danger">{errors.description.message}</p>}
              <p className="mt-1 text-[11px] text-ink-3">Hiện ở tab "Tổng quan" của trang khóa học. Số bài, video, quiz… được đếm tự động, không cần ghi vào đây.</p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4 mt-4 border-t border-line">
            <Button type="button" variant="ghost" onClick={onClose}>Hủy</Button>
            <Button type="submit" disabled={isSubmitting || uploading}>
              {isSubmitting ? 'Đang lưu…' : mode === 'create' ? 'Tạo khóa học' : 'Lưu thay đổi'}
            </Button>
          </div>
        </form>
    </Dialog>
  );
}

/* ── Helpers ────────────────────────────────────────────────────── */
const LOCKED_CLS = 'opacity-60 cursor-not-allowed';

export const inputCls = (err) => cn(
  'field',
  err && 'border-danger focus:border-danger focus:ring-danger/15',
);

/** Nhãn gắn với ô nhập (htmlFor/id) khi Field chỉ bọc một ô — trình đọc màn hình đọc đúng tên trường, bấm nhãn thì focus ô. */
export function Field({ label, error, children, className }) {
  const autoId = useId();
  const single = Children.count(children) === 1 && isValidElement(children) && typeof children.type === 'string'
    ? children : null;
  const id = single ? (single.props.id ?? autoId) : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">{label}</label>
      {single && !single.props.id ? cloneElement(single, { id }) : children}
      {error && <p className="mt-1 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

/* ── Quiz Editor Modal ──────────────────────────────────────────── */
const EMPTY_QUESTION = () => ({
  question: '', type: 'single',
  options: [{ text: '', isCorrect: false }, { text: '', isCorrect: false }],
});

export function QuizEditorModal({ apiBase, lesson, onClose }) {
  const qc = useQueryClient();
  const queryKey = ['course-quiz', apiBase, lesson.id];

  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: () => api.get(`${apiBase}/lessons/${lesson.id}/quiz`).then(r => r.data),
  });

  const quiz = data?.quiz ?? null;

  // Settings form state
  const [title,     setTitle]     = useState('');
  const [passScore, setPassScore] = useState(70);
  const [savingSettings, setSavingSettings] = useState(false);

  // Question form state — null means closed
  const [qForm, setQForm] = useState(null);

  useEffect(() => {
    if (quiz) { setTitle(quiz.title ?? ''); setPassScore(quiz.passScore ?? 70); }
  }, [quiz]);

  const refresh = () => qc.invalidateQueries({ queryKey });

  /* Create quiz */
  const handleCreate = async () => {
    setSavingSettings(true);
    try {
      await api.post(`${apiBase}/lessons/${lesson.id}/quiz`, { title, passScore });
      toast.success('Đã tạo quiz');
      refresh();
    } catch (err) { toast.error(apiMessage(err, 'Chưa tạo được quiz. Thử lại sau giây lát.')); }
    finally { setSavingSettings(false); }
  };

  /* Update quiz settings */
  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      await api.put(`${apiBase}/quizzes/${quiz.id}`, { title, passScore });
      toast.success('Đã lưu cài đặt quiz');
      refresh();
    } catch (err) { toast.error(apiMessage(err, 'Chưa lưu được cài đặt quiz. Thử lại sau giây lát.')); }
    finally { setSavingSettings(false); }
  };

  /* Delete quiz */
  const handleDeleteQuiz = async () => {
    if (!(await askConfirm({ title: 'Xóa quiz này?', body: 'Toàn bộ câu hỏi bị xóa theo và không thể hoàn tác. Quiz đã có học viên làm thì không xóa được.', confirmLabel: 'Xóa quiz' }))) return;
    try {
      await api.delete(`${apiBase}/quizzes/${quiz.id}`);
      toast.success('Đã xóa quiz');
      refresh();
    } catch (err) { toast.error(apiMessage(err, 'Chưa xóa được quiz. Thử lại sau giây lát.')); }
  };

  /* Save question (add or update) */
  const handleSaveQuestion = async () => {
    const { id, question, type, options } = qForm;
    if (!question.trim()) { toast.error('Nhập nội dung câu hỏi'); return; }
    if (options.length < 2) { toast.error('Câu hỏi cần ít nhất 2 đáp án'); return; }
    if (!options.some(o => o.isCorrect)) { toast.error('Đánh dấu ít nhất 1 đáp án đúng'); return; }
    if (options.some(o => !o.text.trim())) { toast.error('Điền nội dung cho mọi đáp án, hoặc xóa đáp án trống'); return; }
    try {
      if (id) {
        await api.put(`${apiBase}/quiz-questions/${id}`, { question, type, options });
        toast.success('Đã cập nhật câu hỏi');
      } else {
        await api.post(`${apiBase}/quizzes/${quiz.id}/questions`, { question, type, options });
        toast.success('Đã thêm câu hỏi');
      }
      setQForm(null);
      refresh();
    } catch (err) { toast.error(apiMessage(err, 'Chưa lưu được câu hỏi. Nội dung vẫn còn trong form — thử lại.')); }
  };

  /* Delete question */
  const handleDeleteQuestion = async (qId, qText) => {
    if (!(await askConfirm({ title: 'Xóa câu hỏi này?', body: `"${qText}"`, confirmLabel: 'Xóa câu hỏi' }))) return;
    try {
      await api.delete(`${apiBase}/quiz-questions/${qId}`);
      toast.success('Đã xóa câu hỏi');
      refresh();
    } catch (err) { toast.error(apiMessage(err, 'Chưa xóa được câu hỏi. Thử lại sau giây lát.')); }
  };

  /* Option helpers */
  const setOptionText = (i, v) =>
    setQForm(f => ({ ...f, options: f.options.map((o, idx) => idx === i ? { ...o, text: v } : o) }));

  const setOptionCorrect = (i) =>
    setQForm(f => ({
      ...f,
      options: f.options.map((o, idx) =>
        f.type === 'single'
          ? { ...o, isCorrect: idx === i }
          : idx === i ? { ...o, isCorrect: !o.isCorrect } : o,
      ),
    }));

  const addOption = () =>
    setQForm(f => ({ ...f, options: [...f.options, { text: '', isCorrect: false }] }));

  const removeOption = (i) =>
    setQForm(f => ({ ...f, options: f.options.filter((_, idx) => idx !== i) }));

  return (
    // Câu hỏi được lưu từng cái qua API → chỉ có thể mất câu đang soạn dở (qForm).
    <Dialog onClose={onClose} dismiss="none" onCancel={confirmDiscard(qForm !== null)} aria-labelledby="quiz-editor-title"
      className="max-w-2xl max-h-[90dvh] overflow-hidden open:flex open:flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line shrink-0">
          <div>
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-0.5">Quiz</p>
            <h2 id="quiz-editor-title" className="font-semibold text-[14px] text-ink truncate max-w-[480px]">{lesson.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1.5 rounded hover:bg-bg-2 text-ink-3 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-5">
          {isLoading && <p className="font-mono text-[12px] text-ink-3">Đang tải…</p>}

          {!isLoading && (
            <div className="grid gap-2">
              <QuizImportPanel apiBase={apiBase} lesson={lesson} existing={quiz?.questions.length ?? 0} onImported={refresh} />
              <AiQuizGenerator apiBase={apiBase} lesson={lesson} quizId={quiz?.id ?? null} onAdded={refresh} />
            </div>
          )}

          {!isLoading && !quiz && (
            /* ── Create quiz ── */
            <div className="space-y-3">
              <p className="text-[11px] text-ink-3">Bài học này chưa có quiz</p>
              <div className="flex gap-3 items-end">
                <div className="flex-1">
                  <label htmlFor="quiz-new-title" className="field-label">Tiêu đề (tùy chọn)</label>
                  <input id="quiz-new-title" value={title} onChange={e => setTitle(e.target.value)}
                    placeholder="VD: Kiểm tra cuối bài" className={inputCls()} />
                </div>
                <div className="w-28">
                  <label htmlFor="quiz-new-pass" className="field-label">Điểm đạt %</label>
                  <input id="quiz-new-pass" type="number" min="1" max="100" value={passScore}
                    onChange={e => setPassScore(+e.target.value)} className={inputCls()} />
                </div>
                <Button size="sm" onClick={handleCreate} disabled={savingSettings}>Tạo quiz</Button>
              </div>
            </div>
          )}

          {!isLoading && quiz && (
            <>
              {/* ── Settings ── */}
              <div className="flex gap-3 items-end p-3 bg-bg-2 rounded-lg border border-edge">
                <div className="flex-1">
                  <label htmlFor="quiz-title" className="field-label">Tiêu đề</label>
                  <input id="quiz-title" value={title} onChange={e => setTitle(e.target.value)} className={inputCls()} />
                </div>
                <div className="w-24">
                  <label htmlFor="quiz-pass" className="field-label">Điểm đạt %</label>
                  <input id="quiz-pass" type="number" min="1" max="100" value={passScore}
                    onChange={e => setPassScore(+e.target.value)} className={inputCls()} />
                </div>
                <Button size="sm" onClick={handleSaveSettings} disabled={savingSettings}>Lưu cài đặt</Button>
                <button onClick={handleDeleteQuiz}
                  className="p-1.5 rounded hover:bg-danger/10 text-ink-3 hover:text-danger transition-colors" title="Xóa quiz">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* ── Questions list ── */}
              <div className="space-y-2">
                <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
                  {quiz.questions.length} câu hỏi
                </p>

                {quiz.questions.map((q, qi) => (
                  <div key={q.id} className="border border-edge rounded-lg p-3 bg-bg">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex gap-1.5 flex-1 min-w-0">
                        <span className="font-mono text-[13px] text-ink-3 leading-snug shrink-0">{qi + 1}.</span>
                        <RichContent content={q.question}
                          className="min-w-0 flex-1 text-[13px] font-medium text-ink leading-snug [&_p]:mb-1.5 [&_p:last-child]:mb-0 [&_pre]:my-2 [&_pre]:text-[12px]" />
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button onClick={() => setQForm({ id: q.id, question: q.question, type: q.type, options: q.options.map(o => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })) })}
                          className="p-1 rounded hover:bg-bg-2 text-ink-3 transition-colors">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleDeleteQuestion(q.id, q.question)}
                          className="p-1 rounded hover:bg-danger/10 text-ink-3 hover:text-danger transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 space-y-1">
                      {q.options.map(o => (
                        <div key={o.id} className={cn(
                          'flex items-center gap-2 text-[12px] px-2 py-1 rounded',
                          o.isCorrect ? 'bg-success text-success-ink font-semibold' : 'text-ink-3',
                        )}>
                          <span>{o.isCorrect ? '✓' : '○'}</span>
                          <span>{o.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {/* ── Add question button ── */}
                {!qForm && (
                  <button
                    onClick={() => setQForm(EMPTY_QUESTION())}
                    className="w-full py-2.5 border border-line rounded-lg font-mono text-[11px] text-ink-3 hover:border-accent hover:text-accent transition-colors">
                    + Thêm câu hỏi
                  </button>
                )}
              </div>

              {/* ── Question form ── */}
              {qForm && (
                <div className="border border-accent/40 rounded-lg p-4 space-y-3 bg-bg">
                  <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
                    {qForm.id ? 'Sửa câu hỏi' : 'Câu hỏi mới'}
                  </p>

                  <textarea aria-label="Nội dung câu hỏi" value={qForm.question} onChange={e => setQForm(f => ({ ...f, question: e.target.value }))}
                    rows={2} placeholder="Nhập câu hỏi…"
                    className={cn(inputCls(), 'resize-none w-full')} />

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Loại:</span>
                    {['single', 'multiple'].map(t => (
                      <label key={t} className="flex items-center gap-1.5 text-[12px] text-ink-2 cursor-pointer">
                        <input type="radio" name="qtype" checked={qForm.type === t}
                          onChange={() => setQForm(f => ({ ...f, type: t, options: f.options.map(o => ({ ...o, isCorrect: false })) }))}
                          className="accent-accent" />
                        {t === 'single' ? 'Một đáp án' : 'Nhiều đáp án'}
                      </label>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {qForm.options.map((o, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input
                          aria-label={`Đáp án ${i + 1} là đáp án đúng`}
                          type={qForm.type === 'single' ? 'radio' : 'checkbox'}
                          checked={o.isCorrect}
                          onChange={() => setOptionCorrect(i)}
                          className="accent-accent shrink-0"
                        />
                        <input aria-label={`Nội dung đáp án ${i + 1}`} value={o.text} onChange={e => setOptionText(i, e.target.value)}
                          placeholder={`Đáp án ${i + 1}`}
                          className={cn(inputCls(), 'flex-1')} />
                        {qForm.options.length > 2 && (
                          <button onClick={() => removeOption(i)}
                            className="p-1 rounded hover:bg-danger/10 text-ink-3 hover:text-danger transition-colors">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {qForm.options.length < 6 && (
                      <button onClick={addOption}
                        className="font-mono text-[11px] text-ink-3 hover:text-accent transition-colors">
                        + Thêm đáp án
                      </button>
                    )}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <Button size="sm" onClick={handleSaveQuestion}>Lưu câu hỏi</Button>
                    <Button size="sm" variant="ghost" onClick={() => setQForm(null)}>Hủy</Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
    </Dialog>
  );
}
