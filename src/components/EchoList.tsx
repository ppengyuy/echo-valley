import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COPY } from '../copy';
import type { Echo, MoodKind, Stone } from '../types';
import { echoTimeLabel, fromIso, isoDate, addDays, startOfWeek, dayPeriod, shortDate } from '../utils/date';
import { StoneList } from './StoneList';
import { Modal } from './Modal';
import SwipeRow from '../motion/SwipeRow.jsx';
import SplitText from '../motion/SplitText.jsx';

export type EchoSection = 'echoes' | 'stones';

/** 新旧回音相近时的轻声提示；只带回原话，不解释关联。 */
export interface RelateHint {
  newId: string;
  oldId: string;
}

function moodLabel(mood: MoodKind): string {
  return COPY.mood.options.find((option) => option.key === mood)?.label ?? '';
}

/** 回音列表每页固定条数；超出用分页器翻页，不再一长条往下滚。 */
const ECHO_PAGE_SIZE = 5;

/** 六档状态的固定位置：只把自己标的状态连成线，不打分、不做趋势判断。 */
const MOOD_SCORE: Record<MoodKind, number> = {
  anxious: 0,
  tired: 1,
  calm: 2,
  good: 3,
  light: 4,
  proud: 5,
};
const MOOD_LABELS = ['紧绷', '疲惫', '平稳', '还好', '轻快', '有成就感'];

interface MoodPoint {
  label: string;
  score: number | null;
}

/** 情绪曲线：日 / 周 / 月共用；空档位留空断点，不补值。 */
function MoodCurve({ points }: { points: MoodPoint[] }) {
  const W = 360;
  const H = 150;
  const PL = 36;
  const PR = 14;
  const PT = 14;
  const PB = 26;
  const x = (i: number) => PL + (i / Math.max(1, points.length - 1)) * (W - PL - PR);
  const y = (s: number) => PT + (1 - s / 5) * (H - PT - PB);

  let linePath = '';
  const dots: Array<{ cx: number; cy: number; label: string; score: number }> = [];
  points.forEach((p, i) => {
    if (p.score == null) return;
    const cx = x(i);
    const cy = y(p.score);
    dots.push({ cx, cy, label: p.label, score: p.score });
    const prev = points[i - 1];
    linePath += linePath === '' ? `M ${cx} ${cy}` : prev?.score != null ? ` L ${cx} ${cy}` : ` M ${cx} ${cy}`;
  });

  return (
    <svg className="mood-curve" viewBox={`0 0 ${W} ${H}`} aria-label="情绪曲线">
      {MOOD_LABELS.map((label, s) => (
        <g key={label}>
          <line x1={PL} y1={y(s)} x2={W - PR} y2={y(s)} stroke="var(--line)" strokeWidth="0.6" strokeDasharray="3 5" />
          <text x={PL - 6} y={y(s) + 3} textAnchor="end" fontSize="9" fill="var(--ink-faint)">
            {label}
          </text>
        </g>
      ))}
      {linePath ? <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {dots.map((dot, i) => (
        <g key={i}>
          <circle cx={dot.cx} cy={dot.cy} r="3.4" fill="var(--accent)" />
          <text x={dot.cx} y={H - 8} textAnchor="middle" fontSize="9" fill="var(--ink-faint)">
            {dot.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** 并入回音列表的情绪日历：只按日子标色点，点有回音的日子回看；不做趋势、打分或独立页面。 */
function MoodTimeline({
  echoes,
  onOpen,
}: {
  echoes: Echo[];
  onOpen: (echo: Echo) => void;
}) {
  const byDay = useMemo(() => {
    const map = new Map<string, Echo[]>();
    for (const echo of [...echoes].sort((a, b) => a.createdAt - b.createdAt)) {
      const iso = isoDate(new Date(echo.createdAt));
      const list = map.get(iso);
      if (list) list.push(echo);
      else map.set(iso, [echo]);
    }
    return map;
  }, [echoes]);

  const firstIso = [...byDay.keys()].sort()[0];
  const [viewMonth, setViewMonth] = useState(() => {
    const base = firstIso ? fromIso(firstIso) : new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  /** 点选的日子；再点具体回音才打开详情。 */
  const [selectedIso, setSelectedIso] = useState<string | null>(null);
  const [range, setRange] = useState<'day' | 'week' | 'month'>('day');

  const selectedEchoes = selectedIso ? byDay.get(selectedIso) ?? [] : [];
  const points: MoodPoint[] = useMemo(() => {
    if (!selectedIso) return [];
    const anchor = fromIso(selectedIso);
    if (range === 'day') {
      return [...selectedEchoes]
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((echo) => ({
          label: dayPeriod(echo.createdAt),
          score: echo.mood ? MOOD_SCORE[echo.mood] : null,
        }));
    }
    if (range === 'week') {
      const start = startOfWeek(anchor);
      return Array.from({ length: 7 }, (_, i) => {
        const iso = isoDate(addDays(start, i));
        const list = byDay.get(iso) ?? [];
        const last = [...list].reverse().find((echo) => echo.mood);
        return {
          label: ['一', '二', '三', '四', '五', '六', '日'][i],
          score: last?.mood ? MOOD_SCORE[last.mood] : null,
        };
      });
    }
    const n = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
    return Array.from({ length: n }, (_, i) => {
      const iso = isoDate(new Date(anchor.getFullYear(), anchor.getMonth(), i + 1));
      const list = byDay.get(iso) ?? [];
      const last = [...list].reverse().find((echo) => echo.mood);
      return { label: String(i + 1), score: last?.mood ? MOOD_SCORE[last.mood] : null };
    });
  }, [range, selectedIso, selectedEchoes, byDay]);

  if (byDay.size === 0) return null;

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const leading = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = isoDate(new Date());

  const cells: Array<{ iso: string; day: number; dayEchoes: Echo[] } | null> = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1;
      const iso = isoDate(new Date(year, month, day));
      return { iso, day, dayEchoes: byDay.get(iso) ?? [] };
    }),
  ];

  const shiftMonth = (delta: number) => setViewMonth(new Date(year, month + delta, 1));

  return (
    <div className="mood-calendar" role="dialog" aria-label={COPY.mood.timelineTitle}>
      <div className="mood-calendar-head">
        <button type="button" onClick={() => shiftMonth(-1)} aria-label="上一月">
          ‹
        </button>
        <strong>
          {year}年{month + 1}月
        </strong>
        <button type="button" onClick={() => shiftMonth(1)} aria-label="下一月">
          ›
        </button>
      </div>
      <div className="mood-calendar-grid mood-calendar-week">
        {['一', '二', '三', '四', '五', '六', '日'].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="mood-calendar-grid">
        {cells.map((cell, index) =>
          cell ? (
            (() => {
              const first = cell.dayEchoes[0];
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={cell.dayEchoes.length === 0}
                  className={`mood-calendar-day ${
                    cell.iso === todayIso ? 'is-today' : ''
                  } ${cell.dayEchoes.length ? 'has-echo' : ''} ${
                    selectedIso === cell.iso ? 'is-selected' : ''
                  }`}
                  onClick={() => setSelectedIso(cell.iso)}
                  aria-label={cell.iso}
                >
                  <span className="mood-calendar-num">{cell.day}</span>
                  {first?.mood ? (
                    <span
                      className={`mood-dot mood-${first.mood}`}
                      title={moodLabel(first.mood)}
                    />
                  ) : (
                    <span className="mood-dot mood-none" />
                  )}
                </button>
              );
            })()
          ) : (
            <span key={`blank-${index}`} />
          ),
        )}
      </div>

      {selectedIso && selectedEchoes.length > 0 ? (
        <div className="mood-detail">
          <div className="mood-detail-tabs" role="tablist" aria-label="情绪曲线维度">
            {(['day', 'week', 'month'] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={range === key}
                className={range === key ? 'is-on' : ''}
                onClick={() => setRange(key)}
              >
                {key === 'day' ? '日' : key === 'week' ? '周' : '月'}
              </button>
            ))}
          </div>
          <p className="mood-detail-date">{shortDate(selectedIso)}</p>
          {points.some((p) => p.score != null) ? <MoodCurve points={points} /> : (
            <p className="mood-detail-empty">这几天还没标状态，曲线先空着。</p>
          )}
          <ul className="mood-detail-list">
            {[...selectedEchoes]
              .sort((a, b) => a.createdAt - b.createdAt)
              .map((echo) => (
                <li key={echo.id}>
                  <button type="button" className="mood-detail-row" onClick={() => onOpen(echo)}>
                    {echo.mood ? (
                      <span className={`mood-dot mood-${echo.mood}`} title={moodLabel(echo.mood)} />
                    ) : null}
                    <span className="mood-detail-text">「{echo.text}」</span>
                    <span className="mood-detail-time">{echoTimeLabel(echo.createdAt)}</span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

interface EchoListProps {
  echoes: Echo[];
  view: 'active' | 'archive';
  onView: (view: 'active' | 'archive') => void;
  tagFilter: string;
  onTagFilter: (tag: string) => void;
  onOpen: (echo: Echo) => void;
  onArchive: (echo: Echo, archived: boolean) => void;
  onDelete: (echo: Echo) => void;
  onClear: () => void;
  onTogglePin?: (echo: Echo) => void;
  pinnedCount?: number;
  justSavedId?: string | null;
  // 溪边的石子
  section?: EchoSection;
  onSection?: (section: EchoSection) => void;
  stones?: Stone[];
  reduced?: boolean;
  onStoneIntoWater?: (stone: Stone, written: string) => void;
  onStoneToPath?: (stone: Stone) => void;
  onStoneLetFlow?: (stone: Stone) => void;
  onStoneReorder?: (id: string, targetId: string) => void;
  onStoneTags?: (id: string, tags: string[]) => void;
  stoneFocus?: string | null;
  onStoneFocusHandled?: () => void;
  justPickedId?: string | null;
  /** 新旧回音相近的提示；由上层按六项条件判定后传进来。 */
  relateHint?: RelateHint | null;
  onRelateListen?: (hint: RelateHint) => void;
  onRelateSkip?: () => void;
  /** 跳到单独的写回音页。 */
  onCompose?: () => void;
  /** 看看最近这些回音里有没有反复出现的同一条线。 */
  onEchoThread?: () => void;
}

export function EchoList({
  echoes,
  view,
  onView,
  tagFilter,
  onTagFilter,
  onOpen,
  onArchive,
  onDelete,
  onClear,
  onTogglePin,
  pinnedCount = 0,
  justSavedId,
  section = 'echoes',
  onSection,
  stones = [],
  reduced = false,
  onStoneIntoWater,
  onStoneToPath,
  onStoneLetFlow,
  onStoneReorder,
  onStoneTags,
  stoneFocus = null,
  onStoneFocusHandled,
  justPickedId,
  relateHint = null,
  onRelateListen,
  onRelateSkip,
  onCompose,
  onEchoThread,
}: EchoListProps) {
  const [query, setQuery] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});
  /** 两条回音之间那条极淡的光连线；量不到位置就不画。 */
  const [line, setLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const searching = query.trim().length > 0;
  const active = echoes.filter((echo) => !echo.archived);
  const archived = echoes.filter((echo) => echo.archived);
  const tags = Array.from(new Set(active.map((echo) => echo.tag).filter(Boolean))) as string[];
  // 置顶条目固定在列表顶部（仅在非搜索、非归档时排序，避免和检索结果打架）。
  const base = view === 'archive' ? archived : active;
  const ordered = searching
    ? base
    : [...base].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  let filtered =
    view === 'archive' || tagFilter === 'all' ? ordered : ordered.filter((echo) => echo.tag === tagFilter);
  if (searching) {
    const needle = query.trim().toLocaleLowerCase();
    filtered = filtered.filter((echo) => echo.text.toLocaleLowerCase().includes(needle));
  }

  // 分页：每页固定条数，超出走分页器；筛选条件一变就回到第一页。
  const totalPages = Math.max(1, Math.ceil(filtered.length / ECHO_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * ECHO_PAGE_SIZE, safePage * ECHO_PAGE_SIZE);

  // 删掉最后几条后，page 可能停在已经不存在的页上：把状态也收回来，
  // 否则「上一页」要连点两次才有反应。
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const sameDayCount = (echo: Echo) => {
    const key = new Date(echo.createdAt).toDateString();
    return echoes.filter((item) => new Date(item.createdAt).toDateString() === key).length;
  };

  // 两条都在当前列表里看得见时才画线；被筛选或搜索隐藏就只留文字提示。
  const bothVisible = Boolean(
    relateHint &&
      filtered.some((echo) => echo.id === relateHint.newId) &&
      filtered.some((echo) => echo.id === relateHint.oldId),
  );

  useLayoutEffect(() => {
    if (!relateHint || !bothVisible) {
      setLine(null);
      return;
    }
    const measure = () => {
      const host = listRef.current;
      const from = rowRefs.current[relateHint.newId];
      const to = rowRefs.current[relateHint.oldId];
      if (!host || !from || !to) {
        setLine(null);
        return;
      }
      const base = host.getBoundingClientRect();
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      setLine({
        x1: a.left - base.left + 15,
        y1: a.top - base.top + a.height / 2,
        x2: b.left - base.left + 15,
        y2: b.top - base.top + b.height / 2,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    const host = listRef.current;
    host?.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.removeEventListener('resize', measure);
      host?.removeEventListener('scroll', measure);
    };
  }, [relateHint, bothVisible, filtered.length]);

  // 提示收起时，顺手把线也擦掉。
  useEffect(() => {
    if (!relateHint) setLine(null);
  }, [relateHint]);

  // 切换视图、搜索、标签或分区时，页码回到第一页。
  useEffect(() => {
    setPage(1);
  }, [view, query, tagFilter, section]);

  const relateOld = relateHint ? echoes.find((echo) => echo.id === relateHint.oldId) : undefined;

  return (
    <div className="echo-view">
      {onSection ? (
        <div className="segmented echo-section" role="tablist" aria-label="聆听的去处">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'echoes'}
            className={section === 'echoes' ? 'is-on' : ''}
            onClick={() => onSection('echoes')}
          >
            {COPY.stone.sectionEchoes}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'stones'}
            className={section === 'stones' ? 'is-on' : ''}
            onClick={() => onSection('stones')}
          >
            {COPY.stone.sectionStones}
          </button>
        </div>
      ) : null}

      {section === 'stones' ? (
        <StoneList
          stones={stones}
          reduced={reduced}
          onIntoWater={(stone, written) => onStoneIntoWater?.(stone, written)}
          onToPath={(stone) => onStoneToPath?.(stone)}
          onLetFlow={(stone) => onStoneLetFlow?.(stone)}
          onReorder={(id, targetId) => onStoneReorder?.(id, targetId)}
          onUpdateTags={(id, tags) => onStoneTags?.(id, tags)}
          justPickedId={justPickedId}
          focusId={stoneFocus}
          onFocusHandled={onStoneFocusHandled}
        />
      ) : (
        <>
      <div className="echo-toolbar">
        <div className="segmented" role="tablist" aria-label="回音的去处">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'active'}
            className={view === 'active' ? 'is-on' : ''}
            onClick={() => onView('active')}
          >
            山谷里的回音
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'archive'}
            className={view === 'archive' ? 'is-on' : ''}
            onClick={() => onView('archive')}
          >
            {COPY.archivedTitle}
          </button>
        </div>
        <div className="echo-toolbar-right">
          <span className="echo-count">{base.length} 条回音</span>
          {onEchoThread && section === 'echoes' && view === 'active' ? (
            <button type="button" className="text-button small echo-thread-entry" onClick={onEchoThread}>
              有没有一条线
            </button>
          ) : null}
          {onCompose ? (
            <button type="button" className="button primary small echo-compose-entry" onClick={onCompose}>
              写一条回音
            </button>
          ) : null}
        </div>
      </div>

      {view === 'active' ? (
        <div className="echo-search">
          <span className="echo-search-icon" aria-hidden="true">⌕</span>
          <input
            type="search"
            value={query}
            placeholder={COPY.searchPlaceholder}
            aria-label={COPY.searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
          />
          {searching ? (
            <button type="button" className="echo-search-clear" onClick={() => setQuery('')}>
              清除
            </button>
          ) : null}
        </div>
      ) : null}

      {view === 'archive' ? <p className="echo-note">{COPY.archivedNote}</p> : null}

      {view === 'active' && !searching && active.length > 0 ? (
        <button
          type="button"
          className="mood-calendar-entry"
          onClick={() => setCalendarOpen(true)}
          aria-haspopup="dialog"
        >
          <span className="mood-calendar-entry-text">
            <span className="mood-timeline-title">{COPY.mood.timelineTitle}</span>
            <span className="mood-timeline-hint">{COPY.mood.timelineHint}</span>
          </span>
          <span className="mood-calendar-entry-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
              <path d="M3.5 9.5h17M8 3v4M16 3v4" />
            </svg>
          </span>
        </button>
      ) : null}

      {view === 'active' && tags.length > 0 ? (
        <div className="tag-filter" aria-label="按标签聆听">
          <button
            type="button"
            className={`tag-pill ${tagFilter === 'all' ? 'is-on' : ''}`}
            onClick={() => onTagFilter('all')}
          >
            {COPY.tagFilterAll}
          </button>
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`tag-pill ${tagFilter === tag ? 'is-on' : ''}`}
              onClick={() => onTagFilter(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <div className="echo-empty">
          <div className="echo-empty-rings" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <SplitText
            key={`empty-${searching}-${view}-${tagFilter}`}
            text={
              searching
                ? COPY.searchEmpty
                : view === 'archive'
                  ? COPY.archiveEmpty
                  : tagFilter !== 'all'
                    ? COPY.tagEmpty
                    : COPY.echoEmpty
            }
            splitType="lines"
            effect="fade"
            trigger="load"
            duration={0.8}
            className="echo-empty-line"
          />
        </div>
      ) : (
        <>
        <div className="echo-list" ref={listRef}>
          {/* 极细极淡的光连线，不抢视觉；量不到位置就不画 */}
          {line ? (
            <svg className="relate-line" aria-hidden="true">
              <line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
            </svg>
          ) : null}
          {pageItems.map((echo) => (
            <SwipeRow
              key={echo.id}
              label="一条回音"
              actionWidth={76}
              actions={[
                { id: 'archive', label: echo.archived ? COPY.actions.unarchive : COPY.actions.archive },
                { id: 'letgo', label: COPY.actions.letGo, color: 'var(--ink-soft)' },
              ]}
              onAction={(action: any) => {
                if (action.id === 'archive') onArchive(echo, !echo.archived);
                if (action.id === 'letgo') onDelete(echo);
              }}
            >
            <article
              ref={(node) => {
                rowRefs.current[echo.id] = node;
              }}
              className={`echo-row ${echo.pinned ? 'is-pinned' : ''} ${justSavedId === echo.id ? 'just-saved' : ''} ${echo.mirror ? 'mirror' : ''} ${
                relateHint && (relateHint.newId === echo.id || relateHint.oldId === echo.id)
                  ? 'is-related'
                  : ''
              }`}
            >
              <button
                type="button"
                className="ripple-mark"
                aria-label={`${COPY.actions.listen}这段回音`}
                onClick={() => onOpen(echo)}
              >
                <span />
                <span />
                <span />
              </button>
              <div className="echo-main">
                <button type="button" className="echo-text" onClick={() => onOpen(echo)}>
                  「{echo.text}」
                </button>
                <div className="echo-meta">
                  {echo.mood ? (
                    <span
                      className={`mood-dot mood-${echo.mood}`}
                      title={moodLabel(echo.mood)}
                    />
                  ) : null}
                  <span>{echoTimeLabel(echo.createdAt, sameDayCount(echo))}</span>
                  {echo.pinned ? <span className="pinned-mark">留在这</span> : null}
                  {echo.tag ? <span className="echo-tag"># {echo.tag}</span> : null}
                  {echo.mirror ? <span className="mirror-mark">{COPY.mirrorMark}</span> : null}
                  {echo.fromStone ? (
                    <span className="from-stone-mark">{COPY.stone.fromStoneMark}</span>
                  ) : null}
                  {echo.fromJournal ? (
                    <span className="from-journal-mark">{COPY.stone.fromJournalMark}</span>
                  ) : null}
                </div>
                <div className="echo-actions">
                  <button type="button" title={COPY.actionHints.listen} onClick={() => onOpen(echo)}>
                    {COPY.actions.listen}
                  </button>
                  {!echo.archived && onTogglePin ? (
                    <button
                      type="button"
                      className={echo.pinned ? 'pin-button is-on' : 'pin-button'}
                      title={echo.pinned ? COPY.unpin : COPY.pinHint}
                      disabled={!echo.pinned && pinnedCount >= 3}
                      onClick={() => onTogglePin(echo)}
                    >
                      {echo.pinned ? COPY.unpin : '留在这'}
                    </button>
                  ) : null}
                  {echo.archived ? (
                    <button
                      type="button"
                      title={COPY.actionHints.unarchive}
                      onClick={() => onArchive(echo, false)}
                    >
                      {COPY.actions.unarchive}
                    </button>
                  ) : (
                    <button
                      type="button"
                      title={COPY.actionHints.archive}
                      onClick={() => onArchive(echo, true)}
                    >
                      {COPY.actions.archive}
                    </button>
                  )}
                  <button
                    type="button"
                    className="danger-quiet"
                    title={COPY.actionHints.letGo}
                    onClick={() => onDelete(echo)}
                  >
                    {COPY.actions.letGo}
                  </button>
                </div>
              </div>

              {/* 相近提示：只出现在新回音下方，问一句，不替用户下结论 */}
              {relateHint && relateHint.newId === echo.id && relateOld ? (
                <div className="relate-hint" role="status">
                  <p>{COPY.relate.hint}</p>
                  <div className="relate-hint-actions">
                    <button
                      type="button"
                      className="button ghost small"
                      onClick={() => onRelateListen?.(relateHint)}
                    >
                      {COPY.relate.listen}
                    </button>
                    <button type="button" className="text-button small" onClick={onRelateSkip}>
                      {COPY.relate.skip}
                    </button>
                  </div>
                </div>
              ) : null}
            </article>
            </SwipeRow>
          ))}
        </div>
        {totalPages > 1 ? (
          <div className="echo-pager">
            <button
              type="button"
              className="echo-pager-btn"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </button>
            <span className="echo-pager-info">
              第 {safePage} / {totalPages} 页
            </span>
            <button
              type="button"
              className="echo-pager-btn"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
            </button>
          </div>
        ) : null}
        </>
      )}
      {view === 'active' && active.length >= 10 ? <p className="echo-limit">{COPY.echoLimit}</p> : null}

      {echoes.length > 0 ? (
        <div className="echo-clear">
          <button type="button" className="text-button" onClick={onClear}>
            {COPY.clearValley}
          </button>
        </div>
      ) : null}
        </>
      )}

      <Modal
        open={calendarOpen}
        title={COPY.mood.timelineTitle}
        onClose={() => setCalendarOpen(false)}
        label="mood-calendar"
      >
        <MoodTimeline
          echoes={active}
          onOpen={(echo) => {
            setCalendarOpen(false);
            onOpen(echo);
          }}
        />
      </Modal>
    </div>
  );
}
