import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { useMemo } from 'react';
import { useTheme } from '@/store/theme';
import { cn } from '@/lib/utils';

const EXTENSIONS = { javascript: [javascript()], typescript: [javascript({ typescript: true })] };

/** Editor JS / TS (CodeMirror 6, đóng gói sẵn — không tải từ CDN). Import qua React.lazy để không nặng bundle chính. */
export default function CodeEditor({ value, onChange, height = '100%', readOnly = false, className, language = 'javascript', ariaLabel = 'Trình soạn code', alwaysDark = false }) {
  const mode = useTheme((s) => s.mode);
  // Tên cho vùng contenteditable của CodeMirror — trình đọc màn hình không đọc được <label> rời
  const extensions = useMemo(
    () => [...(EXTENSIONS[language] ?? EXTENSIONS.javascript), EditorView.contentAttributes.of({ 'aria-label': ariaLabel })],
    [language, ariaLabel],
  );
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme={alwaysDark || mode === 'dark' ? oneDark : 'light'}
      height={height}
      readOnly={readOnly}
      basicSetup={{ tabSize: 2, foldGutter: false }}
      className={cn('text-[13px] [&_.cm-editor]:outline-none', className)}
    />
  );
}
