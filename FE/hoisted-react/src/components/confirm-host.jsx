import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.jsx';
import { settleConfirm, useConfirmRequest } from '@/lib/confirm';

/** Nơi hiển thị duy nhất của askConfirm() (lib/confirm.js) — đặt một lần trong main.jsx. */
export function ConfirmHost() {
  const request = useConfirmRequest((s) => s.request);
  const { pathname } = useLocation();

  // Bấm Back khi popup đang mở: câu hỏi thuộc trang cũ, coi như Hủy
  useEffect(() => () => settleConfirm(false), [pathname]);

  if (!request) return null;
  return (
    <ConfirmDialog key={request.id} title={request.title} confirmLabel={request.confirmLabel} cancelLabel={request.cancelLabel}
      destructive={request.destructive} onConfirm={() => settleConfirm(true)} onClose={() => settleConfirm(false)}>
      {request.body}
    </ConfirmDialog>
  );
}
