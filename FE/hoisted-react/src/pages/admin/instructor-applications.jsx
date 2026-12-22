import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Ban, X, FileText, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { APPLICATION_BADGE, ApplicationDialog } from '@/components/application-dialog.jsx';
import { CvFileRow } from '@/components/cv-picker.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { cn } from '@/lib/utils';

const TABS = [['PENDING', 'Chờ duyệt'], ['APPROVED', 'Đã duyệt'], ['REJECTED', 'Từ chối'], ['', 'Tất cả']];

const APPROVE_FAILED = 'Chưa duyệt được đơn. Thử lại sau giây lát.';

/** Duyệt đơn đăng ký làm giảng viên. */
export default function AdminInstructorApplicationsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('PENDING');
  const [rejecting, setRejecting] = useState(null);
  const [viewing, setViewing] = useState(null);
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['admin-applications', status],
    queryFn: () => api.get('/api/admin/instructor-applications', { params: status ? { status } : {} }).then((r) => r.data),
    ...LIVE,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-applications'] });

  const approve = useMutation({
    mutationFn: (id) => api.put(`/api/admin/instructor-applications/${id}/approve`),
    onSuccess: () => { toast.success('Đã duyệt. Tài khoản đã được cấp quyền giảng viên.'); setViewing(null); },
    // Popup đang mở thì lỗi hiện trong popup (toast nằm dưới lớp nền)
    onError: (err) => { if (!viewing) toast.error(apiMessage(err, APPROVE_FAILED)); },
    onSettled: refresh, // đơn vừa bị thu hồi / người khác đã xử lý → danh sách mới
  });

  // Link ký sẵn chỉ sống vài phút → xin mới mỗi lần bấm; server trả về dạng tải xuống nên trang này không bị rời đi
  const openCv = useMutation({
    mutationFn: (id) => api.get(`/api/admin/instructor-applications/${id}/cv`).then((r) => r.data),
    onSuccess: ({ url }) => window.location.assign(url),
  });

  const open = (a) => { approve.reset(); openCv.reset(); setViewing(a); };
  // Bản mới nhất của đơn đang xem; không còn trong danh sách = vừa được thu hồi hoặc xử lý ở nơi khác
  const current = viewing && data?.applications.find((a) => a.id === viewing.id);
  const gone = viewing && data && !current && !approve.isPending;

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
              <StatusBadge status={APPLICATION_BADGE[a.status]} />
            </div>
            <p className="mt-3 text-[14px] text-ink font-medium">{a.headline}</p>
            <p className="text-[13px] text-ink-2 mt-0.5">Dạy được: {a.expertise}</p>
            <p className="mt-2 text-[13px] text-ink-3 line-clamp-2">{a.bio}</p>
            {a.adminNote && <p className="mt-2 text-[13px] text-danger">Lý do từ chối: {a.adminNote}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <p className="min-w-[200px] flex-1 text-[12px] text-ink-3">
                {a.profile
                  ? `${a.profile.experience.length} công việc · ${a.profile.education.length} học vấn · ${a.profile.skills.length} kỹ năng · ${a.profile.certificates.length} chứng chỉ`
                  : 'Đơn cũ, chưa có hồ sơ chi tiết'}
                {a.cvName && <span className="ml-2 inline-flex items-center gap-1 text-ink-2"><Paperclip className="h-3 w-3" aria-hidden="true" /> có file CV riêng</span>}
              </p>
              <Button size="sm" variant="ghost" onClick={() => open(a)} aria-label={`Xem hồ sơ của ${a.name}`}><FileText className="w-3.5 h-3.5" aria-hidden="true" /> Xem hồ sơ</Button>
              {a.status === 'PENDING' && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setRejecting(a)}><Ban className="w-3.5 h-3.5" /> Từ chối</Button>
                  <Button size="sm" onClick={() => approve.mutate(a.id)} disabled={approve.isPending}><Check className="w-3.5 h-3.5" /> Duyệt</Button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {viewing && (
        <ApplicationDialog application={current ?? viewing} onClose={() => setViewing(null)}
          person={{ name: viewing.name, email: viewing.email, avatar: viewing.avatar }}
          notice={gone
            ? <p role="alert" className="rounded border border-warn/25 bg-warn/10 px-4 py-3 text-[13px] text-ink">Đơn này không còn trong danh sách: người nộp vừa thu hồi, hoặc quản trị viên khác đã xử lý.</p>
            : approve.isError && <p role="alert" className="rounded border border-danger/25 bg-danger/10 px-4 py-3 text-[13px] text-danger">{apiMessage(approve.error, APPROVE_FAILED)}</p>}
          attachment={!gone && ((current ?? viewing).cvName
            ? <CvFileRow name={(current ?? viewing).cvName} pending={openCv.isPending} onDownload={() => openCv.mutate(viewing.id)}
                error={openCv.isError && apiMessage(openCv.error, 'Chưa mở được CV. Thử lại sau giây lát.')} />
            : <p className="text-[13px] text-ink-3">Người nộp không kèm file CV riêng.</p>)}
          actions={!gone && (current ?? viewing).status === 'PENDING' && (
            <>
              <Button variant="ghost" onClick={() => setRejecting(viewing)}><Ban className="w-4 h-4" aria-hidden="true" /> Từ chối</Button>
              <Button onClick={() => approve.mutate(viewing.id)} disabled={approve.isPending}><Check className="w-4 h-4" aria-hidden="true" /> {approve.isPending ? 'Đang duyệt…' : 'Duyệt đơn'}</Button>
            </>
          )} />
      )}
      {rejecting && <RejectModal application={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); setViewing(null); refresh(); }} />}
    </div>
  );
}

function RejectModal({ application, onClose, onDone }) {
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => api.put(`/api/admin/instructor-applications/${application.id}/reject`, { note }),
    onSuccess: () => { toast.success('Đã từ chối và gửi lý do'); onDone(); },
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
          {m.isError && <p role="alert" className="text-[13px] text-danger">{apiMessage(m.error, 'Chưa gửi được quyết định từ chối. Thử lại sau giây lát.')}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>Hủy</Button>
            <Button size="sm" onClick={() => m.mutate()} disabled={!note.trim() || m.isPending}>Từ chối</Button>
          </div>
        </div>
    </Dialog>
  );
}
