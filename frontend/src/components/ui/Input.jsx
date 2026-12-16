import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { cn } from './Card';
import { dmyToIso, isoToDmy } from '../../utils/date';

const BASE_INPUT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm transition-all placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50';

function autoFormatDmyInput(raw, prev) {
  // Allow clean deletion when user is backspacing
  if (raw.length < prev.length) {
    return raw.replace(/[^\d/]/g, '').slice(0, 10);
  }
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

const DateInput = React.forwardRef(
  ({ className, value = '', onChange, min, max, required, disabled, id, name, placeholder, ...rest }, ref) => {
    const normalizedIso = typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : '';
    const [text, setText] = useState(() => isoToDmy(normalizedIso));
    const textInputRef = useRef(null);
    const nativePickerRef = useRef(null);

    useEffect(() => {
      setText(isoToDmy(normalizedIso));
    }, [normalizedIso]);

    const setMergedRef = (node) => {
      textInputRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };

    const emitIso = (nextIso) => {
      if (onChange) {
        onChange({ target: { value: nextIso, name, id } });
      }
    };

    const validateBounds = (iso) => {
      if (!iso) return '';
      if (min && iso < min) return `Date must be on or after ${isoToDmy(min)}`;
      if (max && iso > max) return `Date must be on or before ${isoToDmy(max)}`;
      return '';
    };

    const handleTextChange = (e) => {
      const formatted = autoFormatDmyInput(e.target.value, text);
      setText(formatted);

      if (formatted === '') {
        e.target.setCustomValidity('');
        emitIso('');
        return;
      }

      if (formatted.length === 10) {
        const parsedIso = dmyToIso(formatted);
        if (!parsedIso) {
          e.target.setCustomValidity('Please enter a valid date in dd/mm/yyyy format');
          return;
        }
        const boundError = validateBounds(parsedIso);
        e.target.setCustomValidity(boundError);
        if (!boundError) {
          emitIso(parsedIso);
        }
      } else {
        e.target.setCustomValidity('Please enter a complete date in dd/mm/yyyy format');
      }
    };

    const handleBlur = (e) => {
      if (!text) {
        e.target.setCustomValidity('');
        return;
      }
      const parsedIso = dmyToIso(text);
      const boundError = parsedIso ? validateBounds(parsedIso) : 'Invalid date';
      if (!parsedIso || boundError) {
        // Revert to last valid ISO value so input never silently submits stale data
        setText(isoToDmy(normalizedIso));
        e.target.setCustomValidity('');
      }
      if (rest.onBlur) rest.onBlur(e);
    };

    const handleNativePickerChange = (e) => {
      const nextIso = e.target.value || '';
      setText(isoToDmy(nextIso));
      if (textInputRef.current) {
        textInputRef.current.setCustomValidity('');
      }
      emitIso(nextIso);
    };

    const openNativePicker = () => {
      if (disabled || !nativePickerRef.current) return;
      try {
        if (typeof nativePickerRef.current.showPicker === 'function') {
          nativePickerRef.current.showPicker();
        } else {
          nativePickerRef.current.focus();
        }
      } catch {
        // Safari opens directly via the transparent overlaid input
      }
    };

    return (
      <div className="relative w-full">
        <input
          {...rest}
          ref={setMergedRef}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          maxLength={10}
          value={text}
          onChange={handleTextChange}
          onBlur={handleBlur}
          required={required}
          disabled={disabled}
          placeholder={placeholder || 'dd/mm/yyyy'}
          className={cn(BASE_INPUT_CLASS, 'pr-9', className)}
        />
        <div
          className={cn(
            'absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors',
            disabled && 'pointer-events-none opacity-40'
          )}
          onClick={openNativePicker}
          title="Pick date"
        >
          <Calendar className="h-4 w-4 pointer-events-none" />
          <input
            ref={nativePickerRef}
            type="date"
            tabIndex={-1}
            aria-label="Open calendar picker"
            value={normalizedIso}
            min={min}
            max={max}
            disabled={disabled}
            onChange={handleNativePickerChange}
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
          />
        </div>
      </div>
    );
  }
);
DateInput.displayName = 'DateInput';

export const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  if (type === 'date') {
    return <DateInput ref={ref} className={className} {...props} />;
  }

  return (
    <input
      type={type}
      className={cn(BASE_INPUT_CLASS, className)}
      ref={ref}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export const Label = React.forwardRef(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn(
      'text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
      className
    )}
    {...props}
  />
));
Label.displayName = 'Label';
