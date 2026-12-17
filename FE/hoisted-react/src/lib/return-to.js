/**
 * Giữ chỗ người dùng đang đứng khi phải đi qua /login hoặc /register.
 *   <Link to="/login" state={returnState(location)}>   navigate('/login', { state: returnState(location) })
 * Đăng nhập / đăng ký xong: navigate(returnPath(location.state) ?? '<trang mặc định>').
 */
const AUTH_PAGES = ['/login', '/register', '/forgot-password', '/reset-password'];

export function returnState(location) {
  // Đang ở trang đăng nhập / đăng ký → chuyển tiếp nơi quay về đã có, không trỏ về chính trang đăng nhập
  if (AUTH_PAGES.includes(location.pathname)) return location.state?.from ? { from: location.state.from } : undefined;
  return { from: { pathname: location.pathname, search: location.search, hash: location.hash } };
}

/** Đứng ở trang chủ mà đăng nhập thì không phải "đang dở việc gì" → về trang chính theo vai trò. */
const NOT_A_TASK = [...AUTH_PAGES, '/'];

/** Đường dẫn đầy đủ (kèm ?query#hash) để quay lại, hoặc null. Chỉ nhận đường dẫn nội bộ. */
export function returnPath(state) {
  const from = state?.from;
  if (typeof from?.pathname !== 'string' || !/^\/(?!\/)/.test(from.pathname) || NOT_A_TASK.includes(from.pathname)) return null;
  return `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`;
}
