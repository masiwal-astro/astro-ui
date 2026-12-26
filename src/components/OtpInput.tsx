import { ClipboardEvent, KeyboardEvent, useEffect, useRef } from 'react';

interface DigitBlocksProps {
  length: number;
  slots: string[];
  onChange: (next: string[]) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  autoCompleteFirst?: string;
  groupLabel: string;
  className?: string;
  splitAfter?: number;
  normalizeMultiDigits?: (digits: string) => string;
}

export function DigitBlocks({
  length,
  slots,
  onChange,
  onComplete,
  disabled,
  invalid,
  autoFocus = true,
  autoCompleteFirst = 'off',
  groupLabel,
  className = 'otp-group',
  splitAfter,
  normalizeMultiDigits,
}: DigitBlocksProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (autoFocus) {
      refs.current[0]?.focus();
    }
  }, [autoFocus]);

  const focusSlot = (index: number) => {
    const clamped = Math.max(0, Math.min(length - 1, index));
    refs.current[clamped]?.focus();
  };

  const commit = (next: string[], nextFocusIdx?: number) => {
    onChange(next);
    if (typeof nextFocusIdx === 'number') {
      focusSlot(nextFocusIdx);
    }
    const joined = next.join('');
    if (joined.length === length && next.every((d) => /^\d$/.test(d))) {
      onComplete?.(joined);
    }
  };

  const distribute = (raw: string, startIndex: number) => {
    let digits = raw.replace(/\D/g, '');
    if (!digits) return;
    if (digits.length > 1 && normalizeMultiDigits) {
      digits = normalizeMultiDigits(digits);
    }
    const start = digits.length >= length ? 0 : startIndex;
    const next = Array.from({ length }, (_, i) => slots[i] || '');
    let lastFilled = start;
    for (let offset = 0; offset < digits.length && start + offset < length; offset++) {
      next[start + offset] = digits[offset];
      lastFilled = start + offset;
    }
    const firstEmpty = next.findIndex((d) => !d);
    const targetFocus = firstEmpty >= 0 ? firstEmpty : Math.min(lastFilled + 1, length - 1);
    commit(next, targetFocus);
  };

  const handleChange = (index: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, '');
    if (!digits) {
      const next = Array.from({ length }, (_, i) => (i === index ? '' : slots[i] || ''));
      onChange(next);
      return;
    }
    if (digits.length > 1) {
      distribute(digits, index);
      return;
    }
    const next = Array.from({ length }, (_, i) => (i === index ? digits : slots[i] || ''));
    commit(next, index < length - 1 ? index + 1 : index);
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      const next = Array.from({ length }, (_, i) => slots[i] || '');
      if (next[index]) {
        next[index] = '';
        onChange(next);
      } else if (index > 0) {
        next[index - 1] = '';
        onChange(next);
        focusSlot(index - 1);
      }
      return;
    }
    if (event.key === 'Delete') {
      event.preventDefault();
      const next = Array.from({ length }, (_, i) => (i === index ? '' : slots[i] || ''));
      onChange(next);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusSlot(index - 1);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusSlot(index + 1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      focusSlot(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      focusSlot(length - 1);
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text') || '';
    distribute(text, index);
  };

  return (
    <div className={className} role="group" aria-label={groupLabel}>
      {Array.from({ length }, (_, index) => {
        const digit = slots[index] || '';
        const classes = ['otp-cell'];
        if (digit) classes.push('is-filled');
        if (splitAfter !== undefined && index === splitAfter - 1) classes.push('is-split-end');
        return (
          <input
            key={index}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? autoCompleteFirst : 'off'}
            maxLength={length + 3}
            disabled={disabled}
            value={digit}
            aria-label={`Digit ${index + 1} of ${length}`}
            aria-invalid={invalid || undefined}
            className={classes.join(' ')}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => handleChange(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={(event) => handlePaste(index, event)}
          />
        );
      })}
    </div>
  );
}

export function OtpInput({
  slots,
  onChange,
  onComplete,
  disabled,
  invalid,
  autoFocus = true,
}: {
  slots: string[];
  onChange: (next: string[]) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <DigitBlocks
      length={6}
      slots={slots}
      onChange={onChange}
      onComplete={onComplete}
      disabled={disabled}
      invalid={invalid}
      autoFocus={autoFocus}
      autoCompleteFirst="one-time-code"
      groupLabel="6-digit verification code"
      className="otp-group"
    />
  );
}

function normalizeIndiaPhonePaste(digits: string): string {
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(0, 10);
}

export function PhoneBlocksInput({
  slots,
  onChange,
  disabled,
  invalid,
  autoFocus = true,
}: {
  slots: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <DigitBlocks
      length={10}
      slots={slots}
      onChange={onChange}
      disabled={disabled}
      invalid={invalid}
      autoFocus={autoFocus}
      autoCompleteFirst="tel-national"
      groupLabel="10-digit Indian mobile number"
      className="phone-blocks"
      splitAfter={5}
      normalizeMultiDigits={normalizeIndiaPhonePaste}
    />
  );
}
