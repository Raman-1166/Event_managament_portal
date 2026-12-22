import { useId, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react';
import { FieldMessages } from './FieldMessages';
import { fieldAria, inputClasses } from './fieldStyles';

interface TextAreaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

export function TextAreaField({
  label,
  hint,
  error,
  className = '',
  ref,
  ...textarea
}: TextAreaFieldProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        {label}
      </label>
      <textarea
        id={id}
        ref={ref}
        {...fieldAria(id, hint, error)}
        className={inputClasses(Boolean(error), 'min-h-32 resize-y py-2.5 leading-relaxed')}
        {...textarea}
      />
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
