import { create } from 'zustand';
import { toast } from 'sonner';
import { persist } from 'zustand/middleware';
import { api, setToken, registerLogout } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { useCart } from '@/store/cart';

export const useAuth = create(
  persist(
    (set, get) => ({
      user: null,         // { id, name, email, avatar, role }
      role: 'guest',      // 'guest' | 'user' | 'instructor' | 'admin'
      token: null,
      refreshToken: null,

      login: async ({ email, password }) => {
        const { data } = await api.post('/api/auth/login', { email, password });
        const role = data.user.role.toLowerCase(); // BE returns 'USER'/'ADMIN'
        setToken(data.accessToken);
        // Clear all cached queries so the new user doesn't see the previous user's data
        queryClient.clear();
        set({ user: data.user, role, token: data.accessToken, refreshToken: data.refreshToken });
        return data.user;
      },

      register: async ({ name, email, password }) => {
        const { data } = await api.post('/api/auth/register', { name, email, password });
        const role = data.user.role.toLowerCase();
        setToken(data.accessToken);
        queryClient.clear();
        set({ user: data.user, role, token: data.accessToken, refreshToken: data.refreshToken });
        return data.user;
      },

      updateUser: (updatedUser) => {
        const role = updatedUser.role?.toLowerCase() ?? get().role;
        set({ user: { ...get().user, ...updatedUser }, role });
      },

      // keepCart: bị đăng xuất ngoài ý muốn (hết phiên, thiết bị thứ 3) — cùng một người sẽ đăng nhập lại, đừng xóa giỏ
      logout: ({ keepCart = false } = {}) => {
        const { refreshToken } = get();
        if (refreshToken) api.post('/api/auth/logout', { refreshToken }).catch(() => {});
        setToken(null);
        // Clear cache before resetting state so no stale user data lingers
        queryClient.clear();
        // Giỏ hàng lưu ở localStorage: người đăng nhập sau trên cùng máy không thấy giỏ của người trước
        if (!keepCart) useCart.getState().clear();
        set({ user: null, role: 'guest', token: null, refreshToken: null });
      },
    }),
    {
      name: 'hoisted.auth',
      // Restore in-memory token after page refresh
      onRehydrateStorage: () => (state) => {
        if (state?.token) setToken(state.token);
      },
    },
  ),
);

// Wire logout callback so the 401 interceptor can force-logout.
// Bị đăng xuất ngoài ý muốn (refresh thất bại: tài khoản vừa đăng nhập trên thiết bị thứ 3, đổi mật khẩu ở nơi
// khác, phiên hết hạn) → báo lý do, thay vì âm thầm đưa về trang đăng nhập.
registerLogout(() => {
  // Khách gõ sai mật khẩu cũng nhận 401 → interceptor gọi vào đây. Không có phiên nào để kết thúc,
  // và tuyệt đối không được xóa giỏ hàng họ vừa chọn.
  if (!useAuth.getState().user) return;
  useAuth.getState().logout({ keepCart: true });
  toast.warning('Bạn đã bị đăng xuất', {
    id: 'session-ended',
    description: 'Phiên đã hết hạn, tài khoản vừa đăng nhập trên thiết bị khác (tối đa 2 thiết bị) hoặc đã đổi mật khẩu. Hãy đăng nhập lại.',
    duration: 10_000,
  });
});

// Đăng nhập / đăng xuất ở tab khác → tab này theo ngay, không đợi tải lại trang (và không lẫn dữ liệu của hai tài khoản)
window.addEventListener('storage', (e) => {
  if (e.key !== 'hoisted.auth' || !e.newValue) return;
  const next = JSON.parse(e.newValue).state;
  setToken(next?.token ?? null);
  if (next?.user?.id !== useAuth.getState().user?.id) queryClient.clear();
  useAuth.persist.rehydrate();
});
