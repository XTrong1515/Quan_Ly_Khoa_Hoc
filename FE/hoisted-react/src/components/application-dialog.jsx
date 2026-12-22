import { useId, useRef, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { ApplicationSheet } from '@/components/application-sheet.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { printElement } from '@/lib/print-element';

export const APPLICATION_BADGE = { PENDING: 'pending_review', APPROVED: 'approved', REJECTED: 'rejected', WITHDRAWN: 'withdrawn' };

/**
 * Popup xem đơn ứng tuyển giảng viên. person = { name, email, avatar }.
 * attachment: khối file CV riêng bên dưới bản CV; actions: nút ở chân popup; notice: dòng báo phía trên (lỗi, đơn vừa đổi trạng thái…).
 * Lỗi phải hiện trong popup: toast nằm dưới lớp nền của <dialog>.
 */
export function ApplicationDialog({ application, person, notice, attachment, actions, onClose }) {
  const titleId = useId();
  const sheet = useRef(null);
  const [printing, setPrinting] = useState(false);
  const name = application.profile?.fullName || person.name;

  const print = async () => {
    setPrinting(true);
    try { await printElement(sheet.current.firstElementChild, `CV - ${name} - LearningJS`); } finally { setPrinting(false); }
  };

  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="max-w-[920px]">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-edge bg-bg-1 px-3 py-3 sm:gap-3 sm:px-6">
        <h2 id={titleId} className="min-w-0 truncate font-display text-[15px] font-semibold text-ink sm:text-[16px]">Hồ sơ ứng tuyển</h2>
        <StatusBadge status={APPLICATION_BADGE[application.status]} />
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={print} disabled={printing} aria-label="In hoặc lưu PDF">
          <Printer className="h-3.5 w-3.5" aria-hidden="true" /> <span className="hidden sm:inline">In / lưu PDF</span>
        </Button>
        <button type="button" onClick={onClose} aria-label="Đóng" className="grid h-8 w-8 shrink-0 place-items-center rounded text-ink-3 hover:bg-bg-2 hover:text-ink">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5 bg-bg p-3 sm:p-6">
        {notice}
        {application.status === 'REJECTED' && application.adminNote && (
          <p className="rounded border border-danger/25 bg-danger/10 px-4 py-3 text-[13px] text-ink [overflow-wrap:anywhere]"><b className="text-danger">Lý do từ chối:</b> {application.adminNote}</p>
        )}
        <div ref={sheet}>
          <ApplicationSheet application={application} name={person.name} email={person.email} avatar={person.avatar} className="shadow-md" />
        </div>
        {attachment}
      </div>

      {actions && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-edge bg-bg-1 px-4 py-3 sm:px-6">{actions}</div>
      )}
    </Dialog>
  );
}
