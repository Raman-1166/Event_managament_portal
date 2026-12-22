import { useId, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react';
import { FieldMessages } from './FieldMessages';
import { fieldAria, inputClasses } from './fieldStyles';

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string;
  ref?: Ref<HTMLSelectElement>;
}

export function SelectField({
  label,
  hint,
  error,
  className = '',
  ref,
  children,
  ...select
}: SelectFieldProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        ref={ref}
        {...fieldAria(id, hint, error)}
        className={inputClasses(Boolean(error), 'cursor-pointer pr-9')}
        {...select}
      >
        {children}
      </select>
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
