import { GENDERS, LANGUAGES, RELATIONSHIPS, type Gender, type LanguageCode, type Relationship } from '../content/site';
import { formatDobInput, parseDob } from '../lib/dob';
import type { ProfileDraft, Uncertainty } from '../services/types';
import { PlaceAutocomplete } from './PlaceAutocomplete';
import { TimeClockInput } from './TimeClockInput';

export interface BirthDraft {
  name: string;
  relationship: Relationship;
  gender: Gender | '';
  date: string;
  time: string;
  timeUnknown: boolean;
  uncertaintyMinutes: Uncertainty;
  place: string;
  language: LanguageCode;
  tzOffset?: string;
  tzName?: string;
  lat?: number | null;
  lon?: number | null;
}

export function emptyDraft(partial?: Partial<BirthDraft>): BirthDraft {
  return {
    name: '',
    relationship: 'Self',
    gender: '',
    date: '',
    time: '',
    timeUnknown: false,
    uncertaintyMinutes: 15,
    place: '',
    language: 'en',
    tzOffset: '+05:30',
    tzName: undefined,
    lat: null,
    lon: null,
    ...partial,
  };
}

export function validateDraft(draft: BirthDraft) {
  const errors: Partial<Record<keyof BirthDraft, string>> = {};
  if (draft.name.trim().length < 2) errors.name = 'Enter the name for this chart.';
  if (!draft.gender) errors.gender = 'Select a gender. It is used for karakas.';
  const dobCheck = parseDob(draft.date);
  if (!dobCheck.ok) errors.date = dobCheck.error;
  if (!draft.timeUnknown && !draft.time) errors.time = 'Select a time of birth, or mark it as unknown.';
  else if (!draft.timeUnknown && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(draft.time)) errors.time = 'Select a valid time of birth.';
  if (draft.place.trim().length < 2) errors.place = 'Enter the birthplace (city).';
  return errors;
}

export function toProfileDraft(draft: BirthDraft): ProfileDraft {
  const parsedDob = parseDob(draft.date);
  return {
    name: draft.name.trim(),
    relationship: draft.relationship,
    gender: draft.gender as Gender,
    date: parsedDob.ok ? parsedDob.iso : draft.date,
    dobInput: parsedDob.ok ? parsedDob.apiValue : draft.date.trim(),
    time: draft.timeUnknown ? null : draft.time,
    timeUnknown: draft.timeUnknown,
    uncertaintyMinutes: draft.timeUnknown ? draft.uncertaintyMinutes : null,
    place: draft.place.trim(),
    language: draft.language,
    tzOffset: draft.tzOffset || '+05:30',
    tzName: draft.tzName,
    lat: draft.lat ?? null,
    lon: draft.lon ?? null,
  };
}

export function BirthForm({
  draft,
  errors,
  onChange,
  idPrefix,
  showRelationship = true,
}: {
  draft: BirthDraft;
  errors: Partial<Record<keyof BirthDraft, string>>;
  onChange: (next: BirthDraft) => void;
  idPrefix: string;
  showRelationship?: boolean;
}) {
  const set = <K extends keyof BirthDraft>(key: K, value: BirthDraft[K]) => onChange({ ...draft, [key]: value });
  const parsedDob = draft.date.trim() ? parseDob(draft.date) : null;
  return (
    <div className="form-grid">
      <label className="field" htmlFor={`${idPrefix}-name`}>
        <span>Full name</span>
        <input id={`${idPrefix}-name`} autoComplete="name" value={draft.name} onChange={(event) => set('name', event.target.value)} aria-invalid={!!errors.name} />
        {errors.name && <em role="alert">{errors.name}</em>}
      </label>
      {showRelationship && (
        <label className="field" htmlFor={`${idPrefix}-rel`}>
          <span>Relationship</span>
          <select id={`${idPrefix}-rel`} value={draft.relationship} onChange={(event) => set('relationship', event.target.value as Relationship)}>
            {RELATIONSHIPS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      )}
      <label className="field" htmlFor={`${idPrefix}-gender`}>
        <span>Gender (for karaka)</span>
        <select id={`${idPrefix}-gender`} value={draft.gender} onChange={(event) => set('gender', event.target.value as Gender | '')} aria-invalid={!!errors.gender}>
          <option value="">Select</option>
          {GENDERS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        {errors.gender && <em role="alert">{errors.gender}</em>}
      </label>
      <label className="field" htmlFor={`${idPrefix}-date`}>
        <span>Date of birth <i>(DD/MM/YY)</i></span>
        <input
          id={`${idPrefix}-date`}
          type="text"
          inputMode="numeric"
          placeholder="DD/MM/YY"
          maxLength={10}
          autoComplete="bday"
          value={draft.date}
          onChange={(event) => set('date', formatDobInput(event.target.value, draft.date))}
          aria-invalid={!!errors.date}
        />
        {!errors.date && parsedDob?.ok && <span className="field-hint">{parsedDob.humanLabel}</span>}
        {errors.date && <em role="alert">{errors.date}</em>}
      </label>
      <div className="field">
        <span id={`${idPrefix}-time-label`}>Time of birth <i>(HH : MM : SS)</i></span>
        <TimeClockInput
          id={`${idPrefix}-time`}
          labelledBy={`${idPrefix}-time-label`}
          value={draft.time}
          disabled={draft.timeUnknown}
          invalid={!!errors.time}
          onChange={(next) => set('time', next)}
        />
        <label className="check"><input type="checkbox" checked={draft.timeUnknown} onChange={(event) => set('timeUnknown', event.target.checked)} /> Not sure of exact birth time</label>
        {errors.time && <em role="alert">{errors.time}</em>}
      </div>
      {draft.timeUnknown && (
        <label className="field" htmlFor={`${idPrefix}-window`}>
          <span>Approximate uncertainty</span>
          <select id={`${idPrefix}-window`} value={draft.uncertaintyMinutes} onChange={(event) => set('uncertaintyMinutes', Number(event.target.value) as Uncertainty)}>
            <option value={15}>±15 mins (Standard)</option>
            <option value={30}>±30 mins (Half-hour)</option>
            <option value={60}>±60 mins (Hour window)</option>
          </select>
        </label>
      )}
      <div className="field field--wide">
        <label htmlFor={`${idPrefix}-place`}><span>City / place of birth</span></label>
        <PlaceAutocomplete
          id={`${idPrefix}-place`}
          value={draft.place}
          date={parsedDob?.ok ? parsedDob.iso : draft.date}
          time={draft.timeUnknown ? '12:00' : draft.time}
          tzOffset={draft.tzOffset}
          tzName={draft.tzName}
          invalid={!!errors.place}
          onChangeText={(text) => onChange({ ...draft, place: text, lat: null, lon: null })}
          onSelectPlace={(selected) =>
            onChange({
              ...draft,
              place: selected.name,
              lat: selected.lat,
              lon: selected.lon,
              tzOffset: selected.tz_offset || draft.tzOffset || '+05:30',
              tzName: selected.tz_name || selected.timezone,
            })
          }
        />
        {errors.place && <em role="alert">{errors.place}</em>}
      </div>
      <label className="field field--wide" htmlFor={`${idPrefix}-lang`}>
        <span>Preferred language</span>
        <select id={`${idPrefix}-lang`} value={draft.language} onChange={(event) => set('language', event.target.value as LanguageCode)}>
          {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.native} ({language.label})</option>)}
        </select>
      </label>
    </div>
  );
}
