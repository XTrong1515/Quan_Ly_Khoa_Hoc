import { create } from 'zustand';

/** Câu hỏi đang chờ trả lời — components/confirm-host.jsx hiển thị. Không lưu localStorage. */
export const useConfirmRequest = create(() => ({ request: null }));

let nextId = 0;

/** Trả lời câu hỏi đang mở (true = đồng ý). Gọi khi không có câu hỏi nào thì bỏ qua. */
export function settleConfirm(answer) {
  const { request } = useConfirmRequest.getState();
  if (!request) return;
  useConfirmRequest.setState({ request: null });
  request.resolve(answer);
}

/**
 * Hỏi xác nhận bằng popup của trang, thay cho window.confirm (hộp "localhost says…" của trình duyệt):
 *   if (!(await askConfirm({ title: 'Xóa quiz?', body: '…', confirmLabel: 'Xóa quiz' }))) return;
 * Mặc định là thao tác làm mất dữ liệu (nút đỏ); truyền destructive: false khi không phải.
 */
export function askConfirm({ title, body, confirmLabel, cancelLabel = 'Hủy', destructive = true }) {
  settleConfirm(false); // chỉ một câu hỏi tại một thời điểm
  return new Promise((resolve) => {
    nextId += 1;
    useConfirmRequest.setState({ request: { id: nextId, title, body, confirmLabel, cancelLabel, destructive, resolve } });
  });
}

/** Câu hỏi dùng chung khi đóng form còn thay đổi chưa lưu. */
export const askDiscard = () => askConfirm({
  title: 'Đóng mà không lưu?',
  body: 'Các thay đổi chưa lưu sẽ mất.',
  confirmLabel: 'Đóng, bỏ thay đổi',
  cancelLabel: 'Tiếp tục chỉnh sửa',
});
