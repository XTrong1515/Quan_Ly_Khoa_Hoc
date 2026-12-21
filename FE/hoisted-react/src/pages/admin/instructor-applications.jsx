import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Ban, X, ExternalLink, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { InstructorCv } from '@/components/instructor-cv.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { cn } from '@/lib/utils';

const TABS = [['PENDING', 'Chờ duyệt'], ['APPROVED', 'Đã duyệt'], ['REJECTED', 'Từ chối'], ['', 'Tất cả']];
const BADGE = { PENDING: 'pending_review', APPROVED: 'active', REJECTED: 'rejected' };

/** Duyệt đơn đăng ký làm giảng viên. */
export default function AdminInstructorApplicationsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('PENDING');
  const [rejecting, setRejecting] = useState(null);
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['admin-applications', status],
    queryFn: () => api.get('/api/admin/instructor-applications', { params: status ? { status } : {} }).then((r) => r.data),
    ...LIVE,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-applications'] });

  const approve = useMutation({
    mutationFn: (id) => api.put(`/api/admin/instructor-applications/${id}/approve`),
    onSuccess: () => { toast.success('Đã duyệt — tài khoản đã được cấp quyền giảng viên'); refresh(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa duyệt được đơn. Thử lại sau giây lát.')),
  });

  // Link ký sẵn chỉ sống vài phút → xin mới mỗi lần bấm; server trả về dạng tải xuống nên trang này không bị rời đi
  const openCv = useMutation({
    mutationFn: (id) => api.get(`/api/admin/instructor-applications/${id}/cv`).then((r) => r.data),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (err) => toast.error(apiMessage(err, 'Chưa mở được CV. Thử lại sau giây lát.')),
  });

  return (
    <div className="p-5 sm:p-8">
      <h1 className="display text-[32px] mb-5">Đơn đăng ký giảng viên</h1>

      <div className="inline-flex flex-wrap gap-1 mb-5 border border-edge rounded-sm p-1 bg-bg-1">
        {TABS.map(([v, l]) => (
          <button key={v || 'all'} onClick={() => setStatus(v)} aria-pressed={status === v}
            className={cn('px-3 py-1 rounded-sm text-[13px] font-semibold flex items-center gap-2 transition-colors',
              status === v ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:text-ink hover:bg-bg-2')}>
            {l}
            {v === 'PENDING' && data?.pending > 0 && <span className="font-mono text-[11px] px-1.5 rounded-sm bg-bg-1 text-ink border border-edge">{data.pending}</span>}
          </button>
        ))}
      </div>

      {isLoading && <p className="font-mono text-[12px] text-ink-3">Đang tải…</p>}
      {isError && <QueryError className="mb-3" message="Không tải được danh sách đơn đăng ký." onRetry={refetch} />}
      {!isLoading && !isError && (data?.applications ?? []).length === 0 && <p className="text-[13px] text-ink-3 py-6">{status === 'PENDING' ? 'Không có đơn nào đang chờ duyệt.' : status ? 'Không có đơn nào trong mục này.' : 'Chưa có ai nộp đơn giảng viên.'}</p>}

      <div className="space-y-3">
        {(data?.applications ?? []).map((a) => (
          <div key={a.id} className="card p-5">
            <div className="flex flex-wrap items-start gap-3">
              <div className="flex-1 min-w-[220px]">
                <p className="font-display font-semibold text-[15px] text-ink">{a.name}</p>
                <p className="font-mono text-[11px] text-ink-3">{a.email} · gửi {new Date(a.createdAt).toLocaleString('vi-VN')}</p>
              </div>
              <StatusBadge status={BADGE[a.status]} />
            </div>
            <p className="mt-3 text-[14px] text-ink font-medium">{a.headline}</p>
            <p className="text-[13px] text-accent mt-0.5">{a.expertise}</p>
            {a.profile && (
              <p className="mt-2 text-[13px] text-ink-2">
                <b className="text-ink">{a.profile.fullName}</b>
                {[a.profile.phone, a.profile.birthYear && `sinh ${a.profile.birthYear}`, a.profile.location].filter(Boolean).map((x) => ` · ${x}`).join('')}
              </p>
            )}
            <p className="mt-2 text-[13px] text-ink-2 whitespace-pre-line leading-relaxed">{a.bio}</p>
            {a.profile && (
              <details className="mt-3 rounded-sm border border-edge bg-bg px-4 py-3" open={a.status === 'PENDING'}>
                <summary className="cursor-pointer text-[13px] font-semibold text-ink">
                  Hồ sơ năng lực · {a.profile.experience.length} công việc, {a.profile.education.length} học vấn, {a.profile.skills.length} kỹ năng, {a.profile.certificates.length} chứng chỉ
                </summary>
                <InstructorCv cv={a.profile} className="mt-4" />
              </details>
            )}
            {a.courseIdea && <p className="mt-2 text-[13px] text-ink-3"><b className="text-ink-2">Ý tưởng khóa học:</b> {a.courseIdea}</p>}
            {a.cvName && (
              <p className="mt-3">
                <Button size="sm" variant="ghost" disabled={openCv.isPending} onClick={() => openCv.mutate(a.id)} aria-label={`Tải CV: ${a.cvName}`}>
                  <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> <span className="max-w-[260px] truncate">{a.cvName}</span>
                </Button>
              </p>
            )}
            {a.portfolioUrl && (
              <a href={a.portfolioUrl} target="_blank" rel="noopener noreferrer nofollow"
                className="mt-2 inline-flex items-center gap-1 text-[13px] text-accent hover:underline">
                <ExternalLink className="w-3.5 h-3.5" /> {a.portfolioUrl}
              </a>
            )}
            {a.adminNote && <p className="mt-2 text-[13px] text-danger">Lý do từ chối: {a.adminNote}</p>}
            {a.status === 'PENDING' && (
              <div className="flex justify-end gap-2 mt-4">
                <Button size="sm" variant="ghost" onClick={() => setRejecting(a)}><Ban className="w-3.5 h-3.5" /> Từ chối</Button>
                <Button size="sm" onClick={() => approve.mutate(a.id)} disabled={approve.isPending}><Check className="w-3.5 h-3.5" /> Duyệt</Button>
              </div>
            )}
          </div>
        ))}
      </div>

      {rejecting && <RejectModal application={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); refresh(); }} />}
    </div>
  );
}

function RejectModal({ application, onClose, onDone }) {
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => api.put(`/api/admin/instructor-applications/${application.id}/reject`, { note }),
    onSuccess: () => { toast.success('Đã từ chối và gửi lý do'); onDone(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa gửi được quyết định từ chối. Thử lại sau giây lát.')),
  });
  return (
    <Dialog onClose={onClose} onCancel={confirmDiscard(note.trim() !== '')} aria-labelledby="reject-application-title" className="max-w-md">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h2 id="reject-application-title" className="font-display font-semibold text-[16px] text-ink">Từ chối đơn của {application.name}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1.5 rounded hover:bg-bg-2 text-ink-3"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          <textarea aria-label="Lý do từ chối" value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={500} autoFocus
            placeholder="Lý do — người nộp sẽ thấy để bổ sung và gửi lại"
            className="field resize-none" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>Hủy</Button>
            <Button size="sm" onClick={() => m.mutate()} disabled={!note.trim() || m.isPending}>Từ chối</Button>
          </div>
        </div>
    </Dialog>
  );
}
