import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Clock } from 'lucide-react';
import { useDismissable } from '../lib/useDismissable';

type TimePart = 'hour' | 'minute' | 'second' | 'period';
type Period = 'AM' | 'PM';

interface ParsedTime {
  hour12: string; // '01'..'12'
  minute: string; // '00'..'59'
  second: string; // '00'..'59'
  period: Period;
}

const HOURS_12 = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const SECONDS_60 = MINUTES_60;
const PERIODS: Period[] = ['AM', 'PM'];

function parse24HourTime(value: string): ParsedTime | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value.trim());
  if (!m) return null;
  const h24 = Number(m[1]);
  const minute = m[2];
  const second = m[3] ?? '00';
  const period: Period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    hour12: String(h12).padStart(2, '0'),
    minute,
    second,
    period,
  };
}

function format24HourTime(parts: ParsedTime): string {
  let h24 = Number(parts.hour12) % 12;
  if (parts.period === 'PM') h24 += 12;
  const hh = String(h24).padStart(2, '0');
  return parts.second === '00' ? `${hh}:${parts.minute}` : `${hh}:${parts.minute}:${parts.second}`;
}

interface TimeClockInputProps {
  id?: string;
  labelledBy?: string;
  value: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (next: string) => void;
}

/**
 * Interactive segmented Time of Birth picker where clicking Hour, Minute, Second,
 * or AM/PM immediately opens its dedicated dropdown selector.
 */
export function TimeClockInput({ id, labelledBy, value, disabled, invalid, onChange }: TimeClockInputProps) {
  const [openPart, setOpenPart] = useState<TimePart | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLUListElement>(null);

  const parsed = parse24HourTime(value);
  const hasValue = parsed !== null;

  const close = useCallback(() => setOpenPart(null), []);
  useDismissable({ open: openPart !== null, onClose: close, containerRef });

  // Close if input becomes disabled (e.g. "Not sure of exact birth time" checked)
  useEffect(() => {
    if (disabled && openPart !== null) setOpenPart(null);
  }, [disabled, openPart]);

  // Auto-scroll the currently active option into view whenever a dropdown opens
  useEffect(() => {
    if (!openPart || !dropdownRef.current) return;
    const active = dropdownRef.current.querySelector<HTMLElement>('[aria-selected="true"]');
    if (active) {
      const list = dropdownRef.current;
      list.scrollTop = Math.max(0, active.offsetTop - list.clientHeight / 2 + active.clientHeight / 2);
    }
  }, [openPart]);

  const togglePart = (part: TimePart) => {
    if (disabled) return;
    setOpenPart((current) => (current === part ? null : part));
  };

  const commit = (patch: Partial<ParsedTime>) => {
    const base: ParsedTime = parsed ?? { hour12: '12', minute: '00', second: '00', period: 'AM' };
    onChange(format24HourTime({ ...base, ...patch }));
    setOpenPart(null);
  };

  return (
    <div
      id={id}
      ref={containerRef}
      role="group"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : 'Time of birth'}
      className="time-picker"
      data-open={openPart ?? undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-invalid={invalid ? 'true' : undefined}
    >
      <Clock size={15} strokeWidth={1.6} className="time-picker-icon" aria-hidden />

      {/* Hour segment */}
      <div className="time-seg-wrap">
        <button
          type="button"
          className="time-seg"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={openPart === 'hour'}
          aria-label="Hour"
          onClick={() => togglePart('hour')}
        >
          <span className={hasValue ? 'time-seg-val' : 'time-seg-placeholder'}>
            {hasValue ? parsed.hour12 : 'HH'}
          </span>
          <ChevronDown size={11} strokeWidth={1.8} className={openPart === 'hour' ? 'time-seg-chev is-open' : 'time-seg-chev'} aria-hidden />
        </button>
        {openPart === 'hour' && (
          <ul ref={dropdownRef} className="time-dropdown" role="listbox" aria-label="Select hour" data-lenis-prevent>
            <li className="time-dropdown-head" aria-hidden="true">Hour</li>
            {HOURS_12.map((h) => {
              const selected = parsed?.hour12 === h;
              return (
                <li key={h} role="none">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="time-dropdown-opt"
                    onClick={() => commit({ hour12: h })}
                  >
                    {h}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <span className="time-colon" aria-hidden>:</span>

      {/* Minute segment */}
      <div className="time-seg-wrap">
        <button
          type="button"
          className="time-seg"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={openPart === 'minute'}
          aria-label="Minute"
          onClick={() => togglePart('minute')}
        >
          <span className={hasValue ? 'time-seg-val' : 'time-seg-placeholder'}>
            {hasValue ? parsed.minute : 'MM'}
          </span>
          <ChevronDown size={11} strokeWidth={1.8} className={openPart === 'minute' ? 'time-seg-chev is-open' : 'time-seg-chev'} aria-hidden />
        </button>
        {openPart === 'minute' && (
          <ul ref={dropdownRef} className="time-dropdown" role="listbox" aria-label="Select minute" data-lenis-prevent>
            <li className="time-dropdown-head" aria-hidden="true">Min</li>
            {MINUTES_60.map((m) => {
              const selected = parsed?.minute === m;
              return (
                <li key={m} role="none">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="time-dropdown-opt"
                    onClick={() => commit({ minute: m })}
                  >
                    {m}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <span className="time-colon" aria-hidden>:</span>

      {/* Second segment */}
      <div className="time-seg-wrap">
        <button
          type="button"
          className="time-seg"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={openPart === 'second'}
          aria-label="Second"
          onClick={() => togglePart('second')}
        >
          <span className={hasValue ? 'time-seg-val' : 'time-seg-placeholder'}>
            {hasValue ? parsed.second : 'SS'}
          </span>
          <ChevronDown size={11} strokeWidth={1.8} className={openPart === 'second' ? 'time-seg-chev is-open' : 'time-seg-chev'} aria-hidden />
        </button>
        {openPart === 'second' && (
          <ul ref={dropdownRef} className="time-dropdown" role="listbox" aria-label="Select second" data-lenis-prevent>
            <li className="time-dropdown-head" aria-hidden="true">Sec</li>
            {SECONDS_60.map((s) => {
              const selected = parsed?.second === s;
              return (
                <li key={s} role="none">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="time-dropdown-opt"
                    onClick={() => commit({ second: s })}
                  >
                    {s}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* AM / PM segment */}
      <div className="time-seg-wrap time-seg-wrap--period">
        <button
          type="button"
          className="time-seg time-seg--period"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={openPart === 'period'}
          aria-label="AM or PM"
          onClick={() => togglePart('period')}
        >
          <span className={hasValue ? 'time-seg-val' : 'time-seg-placeholder'}>
            {hasValue ? parsed.period : 'AM'}
          </span>
          <ChevronDown size={11} strokeWidth={1.8} className={openPart === 'period' ? 'time-seg-chev is-open' : 'time-seg-chev'} aria-hidden />
        </button>
        {openPart === 'period' && (
          <ul ref={dropdownRef} className="time-dropdown time-dropdown--period" role="listbox" aria-label="Select AM or PM" data-lenis-prevent>
            {PERIODS.map((p) => {
              const selected = (parsed?.period ?? 'AM') === p;
              return (
                <li key={p} role="none">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="time-dropdown-opt"
                    onClick={() => commit({ period: p })}
                  >
                    {p}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
