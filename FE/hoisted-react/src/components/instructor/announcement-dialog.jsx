import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { confirmDiscard, Dialog } from '@/components/ui/dialog.jsx';
import { api, apiMessage } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { askConfirm } from '@/lib/confirm';

/** Giảng viên gửi thông báo tới học viên của một khóa, xem và gỡ các tin đã gửi. */
export function AnnouncementDialog({ course, onClose }) {
  const ids = useId();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const url = `/api/instructor/courses/${course.id}/announcements`;
  const queryKey = ['course-announcements', course.id];

  const { data, isLoading, isError, refetch } = useQuery({ queryKey, queryFn: () => api.get(url).then((r) => r.data) });
  const sent = data?.announcements ?? [];
  const dirty = !!(title.trim() || content.trim());

  const sendMutation = useMutation({
    mutationFn: () => api.post(url, { title, content }).then((r) => r.data),
    onSuccess: ({ recipients }) => {
      toast.success(`Đã gửi tới ${recipients} học viên`);
      setTitle(''); setContent('');
      qc.invalidateQueries({ queryKey });
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa gửi được thông báo. Nội dung vẫn còn, thử lại sau giây lát.')),
  });
  const deleteMutation = useMutation({
    mutationFn: (id) => api.delete(`${url}/${id}`),
    onSuccess: () => { toast.success('Đã gỡ thông báo'); qc.invalidateQueries({ queryKey }); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa gỡ được thông báo. Thử lại sau giây lát.')),
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (title.trim() && content.trim() && !sendMutation.isPending) sendMutation.mutate();
  };
  const handleClose = async () => {
    if (!dirty || await askConfirm({ title: 'Đóng mà không gửi?', body: 'Nội dung đang soạn sẽ mất.', confirmLabel: 'Đóng, bỏ nội dung', cancelLabel: 'Tiếp tục soạn' })) onClose();
  };

  return (
    <Dialog onClose={onClose} dismiss="closerequest" onCancel={confirmDiscard(dirty)} aria-labelledby={`${ids}-title`} className="max-w-[600px]">
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 id={`${ids}-title`} className="font-display text-[18px] font-semibold text-ink">Thông báo cho học viên</h2>
          <p className="mt-0.5 truncate text-[13px] text-ink-3">{course.title}</p>
        </div>
        <button type="button" onClick={handleClose} aria-label="Đóng"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-bg-2 hover:text-ink">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
        <div>
          <label htmlFor={`${ids}-subject`} className="mb-1.5 block text-[13px] font-medium text-ink">Tiêu đề</label>
          <input id={`${ids}-subject`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} className="field" />
        </div>
        <div>
          <label htmlFor={`${ids}-content`} className="mb-1.5 block text-[13px] font-medium text-ink">Nội dung</label>
          <textarea id={`${ids}-content`} value={content} onChange={(e) => setContent(e.target.value)} maxLength={5000} rows={5}
            className="field resize-y" aria-describedby={`${ids}-hint`} />
          <p id={`${ids}-hint`} className="mt-1.5 text-[12px] text-ink-3">
            Viết được Markdown.{data && ` Tối đa ${data.maxPerDay} thông báo trong 24 giờ.`}
          </p>
        </div>
        <Button type="submit" disabled={!title.trim() || !content.trim() || sendMutation.isPending}>
          <Send className="h-3.5 w-3.5" aria-hidden="true" /> {sendMutation.isPending ? 'Đang gửi…' : 'Gửi cho học viên'}
        </Button>
      </form>

      <section aria-labelledby={`${ids}-sent`} className="border-t border-line px-5 py-5">
        <h3 id={`${ids}-sent`} className="mb-3 text-[14px] font-semibold text-ink">Đã gửi</h3>
        {isLoading && <p className="text-[13px] text-ink-3">Đang tải…</p>}
        {isError && !data && (
          <p className="flex items-center gap-3 text-[13px] text-ink-2" role="alert">
            Không tải được thông báo đã gửi. <Button size="sm" variant="ghost" onClick={() => refetch()}>Thử lại</Button>
          </p>
        )}
        {data && sent.length === 0 && <p className="text-[13px] text-ink-3">Chưa gửi thông báo nào cho khóa này.</p>}
        <ul className="divide-y divide-line">
          {sent.map((a) => (
            <li key={a.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-ink">{a.title}</p>
                <p className="line-clamp-2 text-[13px] text-ink-2">{a.content}</p>
                <p className="mt-1 text-[12px] text-ink-3">{timeAgo(a.createdAt)}, tới {a.recipients} học viên</p>
              </div>
              <button type="button" aria-label={`Gỡ thông báo "${a.title}"`} title="Gỡ thông báo" disabled={deleteMutation.isPending}
                onClick={async () => {
                  if (await askConfirm({ title: 'Gỡ thông báo này?', body: `Học viên sẽ không xem lại được "${a.title}" nữa.`, confirmLabel: 'Gỡ thông báo' })) deleteMutation.mutate(a.id);
                }}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-danger/10 hover:text-danger disabled:opacity-50">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {data && (
          <p className="mt-4 text-[12px] text-ink-3">
            Bài học mới không cần gửi tay: học viên tự nhận thông báo khi bài đã có nội dung, sớm nhất {data.newLessonDelayMinutes} phút sau khi bài hiện với học viên.
          </p>
        )}
      </section>
    </Dialog>
  );
}
