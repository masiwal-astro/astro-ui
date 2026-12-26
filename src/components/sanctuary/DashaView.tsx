import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Crosshair } from 'lucide-react';
import { ExampleMark } from '../Marks';
import { astrology, type BirthProfile, type DashaModel } from '../../services';
import type { DashaNode } from '../../services/types';

function fraction(startIso: string, endIso: string) {
  const start = new Date(`${startIso}T00:00:00`).getTime();
  const end = new Date(`${endIso}T23:59:59`).getTime();
  if (end <= start) return 0;
  return Math.min(1, Math.max(0, (Date.now() - start) / (end - start)));
}

function inside(node: DashaNode) {
  if (node.status) return node.status === 'current';
  if (!node.startIso || !node.endIso) return false;
  const now = Date.now();
  return now >= new Date(`${node.startIso}T00:00:00`).getTime() && now <= new Date(`${node.endIso}T23:59:59`).getTime();
}

function formatDuration(startIso: string | null, endIso: string | null): string | null {
  if (!startIso || !endIso) return null;
  const start = new Date(`${startIso}T00:00:00`).getTime();
  const end = new Date(`${endIso}T23:59:59`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const days = Math.round((end - start) / (24 * 60 * 60 * 1000));
  if (days >= 365 * 2) {
    const years = Math.floor(days / 365.2425);
    const remMonths = Math.round((days - years * 365.2425) / 30.437);
    if (remMonths >= 12) return `${years + 1}y`;
    return remMonths > 0 ? `${years}y ${remMonths}m` : `${years} yrs`;
  }
  if (days >= 60) {
    const months = Math.floor(days / 30.437);
    const remDays = Math.round(days - months * 30.437);
    return remDays > 0 && months < 12 ? `${months}m ${remDays}d` : `${months} mos`;
  }
  return `${Math.max(1, days)}d`;
}

function nodeKey(node: DashaNode, parentKey: string, idx: number): string {
  return `${parentKey}/${node.level}-${node.lord}-${node.startIso ?? node.start ?? idx}`;
}

function collectDefaultExpanded(roots: DashaNode[]): Set<string> {
  const expanded = new Set<string>();
  const walk = (nodes: DashaNode[], parentKey: string) => {
    nodes.forEach((node, idx) => {
      const key = nodeKey(node, parentKey, idx);
      if (inside(node) && node.children.length > 0) {
        expanded.add(key);
        walk(node.children, key);
      }
    });
  };
  walk(roots, 'root');
  if (expanded.size === 0 && roots[0]?.children.length) {
    expanded.add(nodeKey(roots[0], 'root', 0));
  }
  return expanded;
}

function collectAllBranchKeys(roots: DashaNode[]): Set<string> {
  const keys = new Set<string>();
  const walk = (nodes: DashaNode[], parentKey: string) => {
    nodes.forEach((node, idx) => {
      if (node.children.length > 0) {
        const key = nodeKey(node, parentKey, idx);
        keys.add(key);
        walk(node.children, key);
      }
    });
  };
  walk(roots, 'root');
  return keys;
}

const LEVEL_SHORT: Record<DashaNode['level'], string> = {
  Mahadasha: 'MD',
  Antardasha: 'AD',
  Pratyantar: 'PD',
};

const CHILD_UNIT: Record<DashaNode['level'], string> = {
  Mahadasha: 'ADs',
  Antardasha: 'PDs',
  Pratyantar: '',
};

function useLiveDasha(profile: BirthProfile | null) {
  const [model, setModel] = useState<DashaModel | null>(() => (profile ? astrology.getCachedDasha(profile) : null));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  const key = profile
    ? `${profile.id}|${profile.date}|${profile.time ?? ''}|${profile.rectifiedTime ?? ''}|${profile.place}|${profile.tzOffset ?? ''}`
    : '';

  useEffect(() => {
    if (!profile) {
      setModel(null);
      setLoading(false);
      setError('');
      return;
    }

    const cached = astrology.getCachedDasha(profile);
    if (cached && retry === 0) {
      setModel(cached);
      setLoading(false);
      setError('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');

    astrology
      .dasha(profile, { force: retry > 0 })
      .then((res) => {
        if (cancelled) return;
        setModel(res);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to compute Vimshottari Dasha.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [key, retry]); // eslint-disable-line react-hooks/exhaustive-deps

  return { model, loading, error, reload: () => setRetry((c) => c + 1) };
}

function TreeBranch({
  node,
  pathKey,
  depth,
  expanded,
  onToggle,
}: {
  node: DashaNode;
  pathKey: string;
  depth: number;
  expanded: Set<string>;
  onToggle: (key: string) => void;
}) {
  const current = inside(node);
  const hasChildren = node.children.length > 0;
  const isOpen = hasChildren && expanded.has(pathKey);
  const progress = current && node.startIso && node.endIso ? fraction(node.startIso, node.endIso) : null;
  const duration = formatDuration(node.startIso, node.endIso);
  const status = current ? 'current' : node.status === 'past' ? 'past' : 'future';
  const showNote = Boolean(node.note) && (depth === 0 ? current || isOpen : current && depth === 1);

  const rowContent = (
    <>
      <span className="dtree-toggle" aria-hidden>
        {hasChildren ? (
          <ChevronRight size={15} strokeWidth={1.8} className={isOpen ? 'dtree-chev is-open' : 'dtree-chev'} />
        ) : (
          <span className={current ? 'dtree-leaf-dot is-current' : 'dtree-leaf-dot'} />
        )}
      </span>

      <span className={`dtree-level dtree-level--${depth}`}>{LEVEL_SHORT[node.level]}</span>

      <span className="dtree-main">
        <span className="dtree-title-row">
          <strong className="dtree-lord">{node.lord}</strong>
          {current && <span className="dtree-badge dtree-badge--active">Active now</span>}
          {!current && status === 'past' && depth === 0 && <span className="dtree-badge dtree-badge--past">Completed</span>}
          {hasChildren && !isOpen && (
            <span className="dtree-count">{node.children.length} {CHILD_UNIT[node.level]}</span>
          )}
        </span>
        {showNote && <span className="dtree-note">{node.note}</span>}
        {progress !== null && (
          <span className="dtree-progress" role="img" aria-label={`${Math.round(progress * 100)} percent complete`}>
            <span className="dasha-bar"><i style={{ width: `${Math.max(4, progress * 100)}%` }} /></span>
            <span className="dtree-pct">{Math.round(progress * 100)}%</span>
          </span>
        )}
      </span>

      <span className="dtree-dates">
        <time>{node.start && node.end ? `${node.start} – ${node.end}` : 'Dates unavailable'}</time>
        {duration && <span className="dtree-dur">{duration}</span>}
      </span>
    </>
  );

  return (
    <li
      role="treeitem"
      aria-expanded={hasChildren ? isOpen : undefined}
      aria-selected={current}
      className={`dtree-item dtree-item--d${depth} is-${status}${isOpen ? ' is-open' : ''}`}
    >
      {hasChildren ? (
        <button
          type="button"
          className="dtree-row dtree-row--branch"
          onClick={() => onToggle(pathKey)}
        >
          {rowContent}
        </button>
      ) : (
        <div className="dtree-row dtree-row--leaf">{rowContent}</div>
      )}

      {hasChildren && isOpen && (
        <ul role="group" className={`dtree-group dtree-group--d${depth + 1}${current ? ' is-active-spine' : ''}`}>
          {node.children.map((child, idx) => {
            const childKey = nodeKey(child, pathKey, idx);
            return (
              <TreeBranch
                key={childKey}
                node={child}
                pathKey={childKey}
                depth={depth + 1}
                expanded={expanded}
                onToggle={onToggle}
              />
            );
          })}
        </ul>
      )}
    </li>
  );
}

export function DashaView({ profile }: { profile: BirthProfile | null }) {
  const { model, loading, error, reload } = useLiveDasha(profile);

  const roots = useMemo(() => {
    if (model?.roots && model.roots.length > 0) return model.roots;
    if (model?.tree) return [model.tree];
    return [];
  }, [model]);

  const [expanded, setExpanded] = useState<Set<string>>(() => collectDefaultExpanded(roots));

  const rootsSignature = useMemo(
    () => roots.map((r) => `${r.lord}-${r.startIso ?? r.start ?? ''}`).join('|'),
    [roots],
  );

  useEffect(() => {
    setExpanded(collectDefaultExpanded(roots));
  }, [rootsSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  const allBranches = useMemo(() => collectAllBranchKeys(roots), [roots]);
  const allExpanded = allBranches.size > 0 && expanded.size >= allBranches.size;

  const toggleNode = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (!profile) return <p className="notice">Add a birth chart in Family Vault to open the Vimshottari timeline.</p>;

  const activeMd = model?.tree ?? roots.find((r) => inside(r)) ?? null;
  const activeAd = activeMd?.children.find((c) => inside(c)) ?? activeMd?.children[0] ?? null;
  const activePd = activeAd?.children.find((c) => inside(c)) ?? null;
  const activeAdProgress = activeAd?.startIso && activeAd.endIso ? fraction(activeAd.startIso, activeAd.endIso) : null;

  return (
    <div className="stack">
      <div className="panel-head">
        <div>
          <p className="label">Parashari · Vimshottari</p>
          <h2>{model?.summary ?? (loading ? 'Computing Vimshottari Dasha…' : 'Vimshottari Timeline')}</h2>
        </div>
        {model?.example && <ExampleMark />}
      </div>

      {loading && !model && (
        <p className="notice" role="status">Computing exact sidereal Moon nakshatra balance and Vimshottari periods for {profile.name}…</p>
      )}

      {error && (
        <div className="notice" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn--ghost" onClick={reload}>Retry calculation</button>
        </div>
      )}

      {activeMd && (
        <section className="dasha-active-card" aria-label="Current active dasha path">
          <div className="dasha-active-head">
            <span className="label label--gold">Active Period Path</span>
            {activeAdProgress !== null && (
              <span className="dasha-active-pct">{Math.round(activeAdProgress * 100)}% through {activeAd?.lord} AD</span>
            )}
          </div>
          <div className="dasha-crumb">
            <div className="dasha-crumb-step">
              <span className="dtree-level dtree-level--0">MD</span>
              <div>
                <strong>{activeMd.lord}</strong>
                <span>{activeMd.start && activeMd.end ? `${activeMd.start} – ${activeMd.end}` : ''}</span>
              </div>
            </div>
            {activeAd && (
              <>
                <ChevronRight size={15} className="dasha-crumb-sep" aria-hidden />
                <div className="dasha-crumb-step">
                  <span className="dtree-level dtree-level--1">AD</span>
                  <div>
                    <strong>{activeAd.lord}</strong>
                    <span>{activeAd.start && activeAd.end ? `${activeAd.start} – ${activeAd.end}` : ''}</span>
                  </div>
                </div>
              </>
            )}
            {activePd && (
              <>
                <ChevronRight size={15} className="dasha-crumb-sep" aria-hidden />
                <div className="dasha-crumb-step is-leaf">
                  <span className="dtree-level dtree-level--2">PD</span>
                  <div>
                    <strong>{activePd.lord}</strong>
                    <span>{activePd.start && activePd.end ? `${activePd.start} – ${activePd.end}` : ''}</span>
                  </div>
                </div>
              </>
            )}
          </div>
          {activeAdProgress !== null && (
            <div className="dasha-bar" role="img" aria-label={`${Math.round(activeAdProgress * 100)} percent across active Antardasha`}>
              <i style={{ width: `${Math.max(4, activeAdProgress * 100)}%` }} />
            </div>
          )}
        </section>
      )}

      {model?.lifePattern && (
        <div className="notice">
          <strong>Life pattern:</strong> {model.lifePattern}
          {model.comingNext && <><br /><strong>Coming next:</strong> {model.comingNext}</>}
        </div>
      )}

      {model?.activeYogas && model.activeYogas.length > 0 && (
        <div className="chips" role="list" aria-label="Active natal yogas">
          {model.activeYogas.map((yoga) => (
            <span key={yoga} className="mark" role="listitem">{yoga}</span>
          ))}
        </div>
      )}

      {roots.length > 0 ? (
        <div className="dtree-shell">
          <div className="dtree-toolbar">
            <div className="dtree-legend" aria-label="Tree depth legend">
              <span><i className="dtree-level dtree-level--0">MD</i> Mahadasha</span>
              <span><i className="dtree-level dtree-level--1">AD</i> Antardasha</span>
              <span><i className="dtree-level dtree-level--2">PD</i> Pratyantar</span>
            </div>
            <div className="dtree-actions">
              <button
                type="button"
                className="dtree-tool-btn"
                onClick={() => setExpanded(collectDefaultExpanded(roots))}
              >
                <Crosshair size={13} strokeWidth={1.7} aria-hidden />
                <span>Active path</span>
              </button>
              <button
                type="button"
                className="dtree-tool-btn"
                onClick={() => setExpanded(allExpanded ? new Set() : new Set(allBranches))}
              >
                {allExpanded ? <ChevronsDownUp size={13} strokeWidth={1.7} aria-hidden /> : <ChevronsUpDown size={13} strokeWidth={1.7} aria-hidden />}
                <span>{allExpanded ? 'Collapse all' : 'Expand all'}</span>
              </button>
            </div>
          </div>

          <ul className="dtree" role="tree" aria-label="Vimshottari Dasha nested timeline">
            {roots.map((rootNode, idx) => {
              const key = nodeKey(rootNode, 'root', idx);
              return (
                <TreeBranch
                  key={key}
                  node={rootNode}
                  pathKey={key}
                  depth={0}
                  expanded={expanded}
                  onToggle={toggleNode}
                />
              );
            })}
          </ul>
        </div>
      ) : !loading ? (
        <div className="empty-levels">
          <p>Mahadasha</p>
          <p>Antardasha</p>
          <p>Pratyantar</p>
        </div>
      ) : null}

      {model && <p className="notice">{model.notice}</p>}
    </div>
  );
}

export function DashaRibbon({ profile }: { profile: BirthProfile | null }) {
  const { model, loading } = useLiveDasha(profile);
  if (!profile) return <p className="ribbon-empty">Dasha: add a chart</p>;
  if (loading && !model) {
    return (
      <div className="dasha-ribbon">
        <div>
          <span className="dasha-dot" aria-hidden />
          <strong>Dasha: Aligning…</strong>
        </div>
      </div>
    );
  }

  const antar = model?.tree?.children.find((c) => inside(c)) ?? model?.tree?.children[0];
  const pratya = antar?.children.find((c) => inside(c)) ?? antar?.children[0];
  const progress = antar?.startIso && antar.endIso ? fraction(antar.startIso, antar.endIso) : 0.5;

  return (
    <div className="dasha-ribbon">
      <div>
        <span className="dasha-dot" aria-hidden />
        <strong>{model?.available && model.tree ? `Dasha: ${model.tree.lord} MD` : 'Dasha: unavailable'}</strong>
        {antar && <span className="dasha-ribbon-ad">{antar.lord} AD{antar.start && antar.end ? ` · ${antar.start} – ${antar.end}` : ''}</span>}
        {pratya && <span className="dasha-ribbon-pd">{pratya.lord} PD{pratya.start && pratya.end ? ` · ${pratya.start} – ${pratya.end}` : ''}</span>}
      </div>
      {model?.available && (
        <div className="dasha-bar" role="img" aria-label={`Position inside ${antar?.lord ?? 'current'} antardasha`}>
          <i style={{ width: `${Math.max(4, progress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}
