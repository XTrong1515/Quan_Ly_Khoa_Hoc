import { useEffect, useRef } from 'react';
import { Toaster as Sonner, useSonner } from 'sonner';
import { AlertTriangle, CheckCircle2, CircleX, Info, LoaderCircle } from 'lucide-react';
import { useTheme } from '@/store/theme';

const ICONS = {
  success: <CheckCircle2 aria-hidden="true" />,
  error:   <CircleX aria-hidden="true" />,
  warning: <AlertTriangle aria-hidden="true" />,
  info:    <Info aria-hidden="true" />,
  loading: <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />,
};

/**
 * Thông báo nhanh (toast) của toàn site. Góc trên bên phải: góc dưới đã có nút trợ lý AI và thanh bước tiếp theo của bài học.
 *
 * Bọc trong popover="manual" để nằm ở top layer: hộp thoại <dialog> cũng ở đó, nếu không thì lỗi báo khi đang mở
 * hộp thoại bị lớp mờ che mất. Mỗi toast mới mở lại popover → luôn nằm trên hộp thoại mở sau cùng.
 * Trình duyệt chưa có Popover API: toast vẫn hiện như cũ, chỉ không nổi lên trên hộp thoại.
 */
export function Toaster() {
  const theme = useTheme((s) => s.mode);
  const { toasts } = useSonner();
  const layer = useRef(null);
  const newest = toasts[0]?.id;

  useEffect(() => {
    const el = layer.current;
    if (newest === undefined || !el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  }, [newest]);

  // React 18 chưa biết thuộc tính popover → đặt tay, chỉ khi trình duyệt hỗ trợ
  useEffect(() => {
    if ('popover' in HTMLElement.prototype) layer.current.setAttribute('popover', 'manual');
  }, []);

  return (
    <div ref={layer} className="toast-layer">
      <Sonner
        theme={theme}
        position="top-right"
        offset={{ top: 76, right: 20 }}
        mobileOffset={{ top: 68, left: 12, right: 12 }}
        gap={10}
        closeButton
        icons={ICONS}
        containerAriaLabel="Thông báo nhanh"
        toastOptions={{ duration: 5000 }}
      />
    </div>
  );
}
