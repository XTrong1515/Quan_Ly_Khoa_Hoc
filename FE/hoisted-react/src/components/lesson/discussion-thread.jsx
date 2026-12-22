import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Check, CornerDownRight, Edit2, RotateCcw, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { askConfirm } from '@/lib/confirm';

/*
 * Một chuỗi hỏi đáp (câu hỏi + câu trả lời). Dùng chung cho trang học và hộp thư câu hỏi của giảng viên.
 */

/** Nhịp tự tải lại khi đang mở hỏi đáp: tin của bên kia tự hiện, không cần tải lại trang. Tab ẩn thì tạm dừng. */
export const THREAD_REFRESH_MS = 5_000;

/** Gọi API cho chuỗi hỏi đáp; onChanged() chạy sau mỗi thay đổi thành công để nơi dùng tải lại dữ liệu. */
export function useThreadActions(onChanged) {
  const options = (fallback) => ({
    onSuccess: onChanged,
    onError: (err) => toast.error(apiMessage(err, fallback)),
  });
  const post = useMutation({
    mutationFn: ({ lessonId, content, parentId }) => api.post(`/api/lessons/${lessonId}/discussions`, { content, parentId }),
    ...options('Chưa gửi được bình luận. Thử lại sau giây lát.'),
  });
  const edit = useMutation({
    mutationFn: ({ id, content }) => api.put(`/api/discussions/${id}`, { content }),
    ...options('Chưa lưu được chỉnh sửa. Thử lại sau giây lát.'),
  });
  const remove = useMutation({
    mutationFn: (id) => api.delete(`/api/discussions/${id}`),
    ...options('Chưa xóa được bình luận. Thử lại sau giây lát.'),
  });
  const resolve = useMutation({
    mutationFn: ({ id, resolved }) => api.put(`/api/discussions/${id}/resolved`, { resolved }),
    ...options('Chưa đổi được trạng thái câu hỏi. Thử lại sau giây lát.'),
  });
  return { post, edit, remove, resolve };
}

const ROLE_LABEL = { instructor: 'Giảng viên', admin: 'Quản trị viên' };

/** Chữ thường + `code` + khối ```; không dựng Markdown / HTML vì đây là nội dung người dùng bất kỳ gõ vào. */
function CommentBody({ content }) {
  const parts = content.split(/```(?:[a-z]+\n)?\n?([\s\S]*?)```/i);
  return (
    <div className="space-y-2 text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
      {parts.map((part, i) => {
        if (i % 2) {
          return (
            <pre key={i} className="overflow-x-auto rounded-md border border-edge bg-bg-2 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink [overflow-wrap:normal]">
              <code>{part.replace(/\n$/, '')}</code>
            </pre>
          );
        }
        if (!part.trim()) return null;
        return (
          <p key={i} className="whitespace-pre-wrap">
            {part.trim().split(/`([^`\n]+)`/).map((text, j) => (j % 2
              ? <code key={j} className="rounded-sm bg-bg-2 px-1 py-0.5 font-mono text-[0.9em] text-ink">{text}</code>
              : text))}
          </p>
        );
      })}
    </div>
  );
}

function Avatar({ author, small }) {
  const size = small ? 'h-6 w-6' : 'h-7 w-7';
  if (author.avatar) return <img src={author.avatar} alt="" className={cn('mt-0.5 shrink-0 rounded-full object-cover', size)} />;
  return (
    <span aria-hidden="true" className={cn('mt-0.5 grid shrink-0 place-items-center rounded-full bg-accent/[0.12] font-mono text-[11px] font-semibold text-accent', size)}>
      {author.name?.[0]?.toUpperCase() ?? '?'}
    </span>
  );
}

const ACTION = 'inline-flex min-h-6 items-center gap-1 text-[12px] text-ink-3 transition-colors disabled:opacity-60';

function Comment({ comment, small, currentUserId, canModerate, actions, children, badge }) {
  const [editing, setEditing] = useState(false);
  const isOwn = comment.author.id === currentUserId;
  const role = ROLE_LABEL[comment.author.role];

  const handleDelete = async () => {
    const body = comment.replies?.length
      ? `${comment.replies.length} câu trả lời bên dưới cũng bị xóa theo.`
      : 'Nội dung bình luận sẽ mất, không khôi phục được.';
    if (await askConfirm({ title: 'Xóa bình luận này?', body, confirmLabel: 'Xóa bình luận' })) actions.remove.mutate(comment.id);
  };

  return (
    <div className="flex gap-3">
      <Avatar author={comment.author} small={small} />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13px] font-medium text-ink">{comment.author.name}</span>
          {role && <span className="rounded-sm bg-accent/[0.12] px-1.5 py-px text-[11px] font-medium text-accent">{role}</span>}
          <time dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString('vi-VN')} className="text-[12px] text-ink-3">
            {timeAgo(comment.createdAt)}
          </time>
          {badge}
        </div>

        {editing ? (
          <CommentForm
            initialValue={comment.content}
            placeholder="Sửa bình luận…"
            submitLabel="Lưu"
            autoFocus
            onSubmit={async (content) => { await actions.edit.mutateAsync({ id: comment.id, content }); setEditing(false); }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <CommentBody content={comment.content} />
            <div className="mt-1 flex flex-wrap items-center gap-x-4">
              {children}
              {isOwn && (
                <button type="button" onClick={() => setEditing(true)} className={cn(ACTION, 'hover:text-ink')}>
                  <Edit2 className="h-3 w-3" aria-hidden="true" /> Sửa
                </button>
              )}
              {(isOwn || canModerate) && (
                <button type="button" onClick={handleDelete} disabled={actions.remove.isPending} className={cn(ACTION, 'hover:text-danger')}>
                  <Trash2 className="h-3 w-3" aria-hidden="true" /> Xóa
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * thread: bình luận gốc kèm replies. canModerate: giảng viên của khóa / admin.
 * replyOpen: mở sẵn ô trả lời (hộp thư mở từ thông báo).
 */
export function DiscussionThread({ thread, lessonId, currentUserId, canModerate, actions, replyOpen = false }) {
  const [replying, setReplying] = useState(replyOpen);
  const resolved = !!thread.resolvedAt;
  // Lời nhắn do giảng viên mở không phải câu hỏi → không có gì để "giải đáp"
  const canResolve = (canModerate || thread.author.id === currentUserId) && !thread.author.role;
  const shared = { currentUserId, canModerate, actions };

  return (
    <div className="space-y-3">
      <Comment
        comment={thread}
        {...shared}
        badge={resolved && (
          <span className="inline-flex items-center gap-1 rounded-sm bg-success/10 px-1.5 py-px text-[11px] font-medium text-success">
            <Check className="h-3 w-3" aria-hidden="true" /> Đã giải đáp
          </span>
        )}
      >
        <button type="button" onClick={() => setReplying((v) => !v)} aria-expanded={replying} className={cn(ACTION, 'hover:text-accent')}>
          <CornerDownRight className="h-3 w-3" aria-hidden="true" /> Trả lời
        </button>
        {canResolve && (
          <button type="button" disabled={actions.resolve.isPending}
            onClick={() => actions.resolve.mutate({ id: thread.id, resolved: !resolved })}
            className={cn(ACTION, resolved ? 'hover:text-ink' : 'hover:text-success')}>
            {resolved
              ? <><RotateCcw className="h-3 w-3" aria-hidden="true" /> Mở lại câu hỏi</>
              : <><Check className="h-3 w-3" aria-hidden="true" /> Đánh dấu đã giải đáp</>}
          </button>
        )}
      </Comment>

      {thread.replies?.length > 0 && (
        <div className="ml-10 space-y-4 border-l border-line pl-3">
          {thread.replies.map((r) => <Comment key={r.id} comment={r} small {...shared} />)}
        </div>
      )}

      {replying && (
        <div className="ml-10">
          <CommentForm
            placeholder="Viết câu trả lời…"
            autoFocus={!replyOpen}
            onSubmit={async (content) => {
              await actions.post.mutateAsync({ lessonId, content, parentId: thread.id });
              setReplying(false);
            }}
            onCancel={() => setReplying(false)}
          />
        </div>
      )}
    </div>
  );
}

/** onSubmit trả promise: gửi lỗi (mất mạng, gửi quá nhanh…) thì giữ nguyên chữ đã gõ. */
export function CommentForm({ placeholder, initialValue = '', submitLabel = 'Gửi', autoFocus = false, onSubmit, onCancel }) {
  const [value, setValue] = useState(initialValue);
  const [sending, setSending] = useState(false);

  const handleSubmit = async () => {
    if (!value.trim() || sending) return;
    setSending(true);
    try {
      await onSubmit(value.trim());
      setValue('');
    } catch { /* useThreadActions đã báo lỗi */ } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-2">
      <textarea
        aria-label={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        rows={Math.min(10, Math.max(2, value.split('\n').length))}
        maxLength={2000}
        autoFocus={autoFocus}
        className="field resize-none"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit(); }}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={handleSubmit} disabled={sending || !value.trim()}>
          <Send className="h-3 w-3" aria-hidden="true" /> {sending ? 'Đang gửi…' : submitLabel}
        </Button>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Hủy</Button>}
        <span className="ml-auto text-right text-[12px] text-ink-3 [@media(pointer:coarse)]:hidden">Code đặt giữa ``` · Ctrl+Enter để gửi</span>
      </div>
    </div>
  );
}
