/* Shared header for /admin pages: title + description + actions */
export function AdminPageHeader({ title, desc, actions }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
      <div>
        <h1 className="display text-[32px] leading-tight">{title}</h1>
        {desc && <p className="text-[13px] text-ink-3 mt-1">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
