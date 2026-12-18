import { QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * networkMode 'always': mặc định ('online') TanStack Query TẠM DỪNG query khi trình duyệt báo mất mạng —
 * lúc đó isLoading và isError đều false, nên trang hiện "404 không tìm thấy" / "không có kết quả" giả.
 * Chạy luôn thì request lỗi mạng đi vào nhánh lỗi có nút "Thử lại" như mọi lỗi khác.
 */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: 'always' } },
});

/**
 * Vừa ghi gì lên máy chủ thì không tin cache nữa: trang mở tiếp theo luôn tải mới, khỏi phải nhớ từng thao tác ảnh hưởng
 * những trang nào (trước đây bấm yêu thích xong, trang Yêu thích vẫn cũ tới khi tải lại).
 * Đang hiện trên màn hình: chỉ tải lại ngay các query LIVE / BROWSE — tải lại bài học là nạp lại video, form là mất chữ đang gõ.
 */
const WRITES = new Set(['post', 'put', 'patch', 'delete']);
api.interceptors.response.use((res) => {
  if (WRITES.has(res.config.method)) {
    queryClient.invalidateQueries({ refetchType: 'none' });
    queryClient.invalidateQueries({ predicate: (q) => q.observers.some((o) => o.options.meta?.live) });
  }
  return res;
});
