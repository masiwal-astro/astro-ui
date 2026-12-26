import { useEffect, useRef, useState } from 'react';
import { astrology, type PlaceSuggestion } from '../services';

export function PlaceAutocomplete({
  id,
  value,
  date,
  time,
  tzOffset,
  tzName,
  placeholder = 'Search city, state, country…',
  invalid,
  onChangeText,
  onSelectPlace,
}: {
  id: string;
  value: string;
  date?: string;
  time?: string;
  tzOffset?: string;
  tzName?: string;
  placeholder?: string;
  invalid?: boolean;
  onChangeText: (text: string) => void;
  onSelectPlace: (place: PlaceSuggestion) => void;
}) {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const skipNextFetch = useRef(false);

  useEffect(() => {
    if (skipNextFetch.current) {
      skipNextFetch.current = false;
      return;
    }
    const q = value.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setOpen(false);
      setSearching(false);
      return;
    }

    let cancelled = false;
    let activeController: AbortController | null = null;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      activeController = new AbortController();
      try {
        const results = await astrology.searchPlace(q, date || undefined, time || undefined, activeController.signal);
        if (cancelled) return;
        setSuggestions(results);
        setOpen(results.length > 0);
        setActiveIdx(-1);
      } catch {
        if (!cancelled) {
          setSuggestions([]);
          setOpen(false);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      activeController?.abort();
    };
  }, [value, date, time]);

  useEffect(() => {
    const onDocPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    return () => document.removeEventListener('pointerdown', onDocPointerDown, true);
  }, []);

  const choose = (item: PlaceSuggestion) => {
    skipNextFetch.current = true;
    onSelectPlace(item);
    setSuggestions([]);
    setOpen(false);
    setActiveIdx(-1);
  };

  return (
    <div className="place-ac" ref={wrapRef}>
      <input
        id={id}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={`${id}-listbox`}
        aria-invalid={invalid}
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          if (suggestions.length > 0) setOpen(true);
        }}
        onChange={(event) => onChangeText(event.target.value)}
        onKeyDown={(event) => {
          if (!open || suggestions.length === 0) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIdx((i) => (i + 1) % suggestions.length);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIdx((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
          } else if (event.key === 'Enter' && activeIdx >= 0) {
            event.preventDefault();
            choose(suggestions[activeIdx]);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && suggestions.length > 0 && (
        <ul id={`${id}-listbox`} role="listbox" className="place-ac-list">
          {suggestions.map((item, idx) => (
            <li key={`${item.name}-${item.lat}-${item.lon}`} role="option" aria-selected={idx === activeIdx}>
              <button
                type="button"
                className={idx === activeIdx ? 'is-focused' : undefined}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(item);
                }}
              >
                <span>{item.name}</span>
                {item.tz_offset && <small>UTC{item.tz_offset}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {searching && <i className="place-ac-hint">Looking up coordinates & historical timezone…</i>}
      {!searching && tzOffset && (
        <i className="place-ac-hint">Timezone: {tzName ? `${tzName} (UTC${tzOffset})` : `UTC${tzOffset}`}</i>
      )}
    </div>
  );
}
