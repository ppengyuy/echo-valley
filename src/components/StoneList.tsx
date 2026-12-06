import { useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';
import type { Stone } from '../types';
import { Modal } from './Modal';
import { StonePebble, shapeFor } from './StonePebble';
import JellyRadio from '../motion/JellyRadio.jsx';

interface StoneListProps {
  stones: Stone[];
  reduced: boolean;
  onIntoWater: (stone: Stone, written: string) => void;
  onToPath: (stone: Stone) => void;
  onLetFlow: (stone: Stone) => void;
  onReorder: (id: string, targetId: string) => void;
  onUpdateTags: (id: string, tags: string[]) => void;
  justPickedId?: string | null;
  /** 从别处点过来、要直接打开的那一颗。 */
  focusId?: string | null;
  onFocusHandled?: () => void;
}

export function StoneList({
  stones,
  reduced,
  onIntoWater,
  onToPath,
  onLetFlow,
  onReorder,
  onUpdateTags,
  justPickedId,
  focusId = null,
  onFocusHandled,
}: StoneListProps) {
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('all');
  const [writing, setWriting] = useState<Stone | null>(null);
  const [draft, setDraft] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [tagEditId, setTagEditId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  /** 点开哪一颗：点石子直接进它自己的那一页，不在列表里撑开。 */
  const [openId, setOpenId] = useState<string | null>(null);
  const waterRef = useRef<HTMLTextAreaElement>(null);

  // 刚捡回来的那一颗，直接送进它自己的页面看一眼。
  useEffect(() => {
    if (justPickedId) setOpenId(justPickedId);
  }, [justPickedId]);

  // 从输入框点过来的石子：展开它，并把「已处理」交回上层，免得反复弹。
  useEffect(() => {
    if (!focusId) return;
    setOpenId(focusId);
    onFocusHandled?.();
  }, [focusId]);

  // 放进水里写的这段也不限字数：框随内容长高，写多少都看得全。
  useEffect(() => {
    const el = waterRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, writing]);

  const saveTags = (stone: Stone) => {
    const list = tagDraft
      .split(/[,，\s]+/)
      .map((item) => item.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 4);
    onUpdateTags(stone.id, list);
    setTagEditId(null);
    setTagDraft('');
  };

  const searching = query.trim().length > 0;
  const tags = Array.from(new Set(stones.flatMap((stone) => stone.tags ?? [])));
  let shown = stoneSorted(stones);
  if (tag !== 'all') shown = shown.filter((stone) => (stone.tags ?? []).includes(tag));
  if (searching) {
    const needle = query.trim().toLocaleLowerCase();
    shown = shown.filter((stone) =>
      `${stone.text} ${stone.source} ${stone.my_note ?? ''}`.toLocaleLowerCase().includes(needle),
    );
  }

  const openWriting = (stone: Stone) => {
    setWriting(stone);
    setDraft('');
  };

  const submitWriting = () => {
    const value = draft.trim();
    if (!value || !writing) return;
    onIntoWater(writing, value);
    setWriting(null);
    setDraft('');
  };

  const beginDrag = (id: string) => {
    if (reduced) return;
    dragIdRef.current = id;
    setDragId(id);
  };

  const dropOn = (targetId: string) => {
    const from = dragIdRef.current;
    dragIdRef.current = null;
    setDragId(null);
    if (from && from !== targetId) onReorder(from, targetId);
  };

  const openStone = openId ? stones.find((stone) => stone.id === openId) ?? null : null;
  const openIndex = openStone ? shown.findIndex((stone) => stone.id === openStone.id) : -1;
  const step = (delta: number) => {
    if (openIndex < 0) return;
    const next = shown[openIndex + delta];
    if (next) setOpenId(next.id);
  };

  return (
    <div className="stone-view">
      {openStone ? (
        <article className="stone-detail">
          <div className="stone-detail-bar">
            <button type="button" className="text-button small" onClick={() => setOpenId(null)}>
              ← 回到溪滩
            </button>
            {openIndex >= 0 ? (
              <span className="stone-detail-index">
                {openIndex + 1} / {shown.length}
              </span>
            ) : null}
          </div>

          <div className="stone-detail-body">
            <div className="stone-detail-pebble" aria-hidden="true">
              <StonePebble shape={shapeFor(openStone.id)} type={openStone.type} size={64} />
            </div>
            <p className="stone-detail-kicker">
              {openStone.type === 'method' ? '方法石子' : '陪你一会儿的一句话'}
            </p>
            <p className="stone-detail-text">{openStone.text}</p>
            <p className="stone-detail-source">
              {COPY.stone.sourceLine.replace('{source}', openStone.source)}
              {openStone.textFrom === 'summary' ? (
                <span className="stone-ai-mark">
                  {' · '}
                  {openStone.summaryFrom === 'zhida'
                    ? COPY.stone.summarySavedMark
                    : COPY.stone.summaryLocalSavedMark}
                </span>
              ) : null}
            </p>
            {openStone.my_note ? (
              <p className="stone-detail-note">批注：{openStone.my_note}</p>
            ) : null}

            <div className="stone-detail-tags">
              {(openStone.tags ?? []).map((item) => (
                <span key={item} className="echo-tag"># {item}</span>
              ))}
              {tagEditId === openStone.id ? (
                <span className="stone-tag-edit">
                  <input
                    value={tagDraft}
                    autoFocus
                    placeholder="标签，逗号分隔"
                    aria-label="给这颗石子贴标签"
                    onChange={(event) => setTagDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') saveTags(openStone);
                      if (event.key === 'Escape') {
                        setTagEditId(null);
                        setTagDraft('');
                      }
                    }}
                  />
                  <button type="button" onClick={() => saveTags(openStone)}>好</button>
                </span>
              ) : (
                <button
                  type="button"
                  className="stone-tag-add"
                  title="贴个标签"
                  onClick={() => {
                    setTagEditId(openStone.id);
                    setTagDraft((openStone.tags ?? []).join(' '));
                  }}
                >
                  + 标签
                </button>
              )}
            </div>

            <div className="stone-detail-actions">
              {openStone.type === 'method' ? (
                <button type="button" className="button primary" onClick={() => onToPath(openStone)}>
                  {COPY.stone.toPath}
                </button>
              ) : (
                <button type="button" className="button primary" onClick={() => openWriting(openStone)}>
                  {COPY.stone.intoWater}
                </button>
              )}
              <button type="button" className="button ghost" onClick={() => onLetFlow(openStone)}>
                {COPY.stone.letFlow}
              </button>
            </div>
          </div>

          {shown.length > 1 ? (
            <div className="stone-detail-nav">
              <button
                type="button"
                className="text-button small"
                disabled={openIndex <= 0}
                onClick={() => step(-1)}
              >
                上一颗
              </button>
              <button
                type="button"
                className="text-button small"
                disabled={openIndex < 0 || openIndex >= shown.length - 1}
                onClick={() => step(1)}
              >
                下一颗
              </button>
            </div>
          ) : null}
        </article>
      ) : (
        <>
          <div className="echo-search">
            <span className="echo-search-icon" aria-hidden="true">⌕</span>
            <input
              type="search"
              value={query}
              placeholder={COPY.stone.searchPlaceholder}
              aria-label={COPY.stone.searchPlaceholder}
              onChange={(event) => setQuery(event.target.value)}
            />
            {searching ? (
              <button type="button" className="echo-search-clear" onClick={() => setQuery('')}>
                清除
              </button>
            ) : null}
          </div>

          {tags.length > 0 ? (
            <div className="tag-filter">
              <JellyRadio
                items={[
                  { value: 'all', label: COPY.tagFilterAll },
                  ...tags.map((item) => ({ value: item, label: item })),
                ]}
                value={tag}
                onChange={(next: any) => setTag(next)}
                size="sm"
                ariaLabel="按标签筛选石子"
                swell={0.08}
                gap={6}
              />
            </div>
          ) : null}

          {shown.length === 0 ? (
            <div className="echo-empty stone-empty">
              <div className="stone-empty-pebbles" aria-hidden="true">
                <StonePebble shape={2} type="touch" size={30} />
                <StonePebble shape={5} type="method" size={26} />
              </div>
              <p>{searching || tag !== 'all' ? COPY.stone.searchEmpty : COPY.stone.empty}</p>
            </div>
          ) : (
            <div className="stone-list">
              {shown.map((stone) => (
                <article
                  key={stone.id}
                  className={`stone-row ${dragId === stone.id ? 'is-dragging' : ''} ${
                    justPickedId === stone.id ? 'just-picked' : ''
                  }`}
                  draggable={!reduced && !searching && tag === 'all'}
                  onDragStart={(event) => {
                    beginDrag(stone.id);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => dropOn(stone.id)}
                  onDragEnd={() => {
                    dragIdRef.current = null;
                    setDragId(null);
                  }}
                >
                  <button
                    type="button"
                    className="stone-row-open"
                    aria-label={`打开这一颗石子：${stone.text.slice(0, 20)}`}
                    onClick={() => setOpenId(stone.id)}
                  >
                    <span className="stone-mark" aria-hidden="true">
                      <StonePebble shape={shapeFor(stone.id)} type={stone.type} size={38} />
                    </span>
                    <span className="stone-main">
                      <span className="stone-text">{stone.text}</span>
                      <span className="stone-source">
                        {COPY.stone.sourceLine.replace('{source}', stone.source)}
                        {stone.textFrom === 'summary' ? (
                          <span className="stone-ai-mark">
                            {' · '}
                            {stone.summaryFrom === 'zhida'
                              ? COPY.stone.summarySavedMark
                              : COPY.stone.summaryLocalSavedMark}
                          </span>
                        ) : null}
                      </span>
                      <span className="stone-meta">
                        {stone.my_note ? <span className="stone-note">批注：{stone.my_note}</span> : null}
                        {(stone.tags ?? []).map((item) => (
                          <span key={item} className="echo-tag"># {item}</span>
                        ))}
                      </span>
                    </span>
                    <span className="stone-row-more" aria-hidden="true">›</span>
                  </button>
                  <div className="stone-actions">
                    {stone.type === 'method' ? (
                      <button type="button" onClick={() => onToPath(stone)}>
                        {COPY.stone.toPath}
                      </button>
                    ) : (
                      <button type="button" onClick={() => openWriting(stone)}>
                        {COPY.stone.intoWater}
                      </button>
                    )}
                    <button type="button" onClick={() => onLetFlow(stone)}>
                      {COPY.stone.letFlow}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {stones.length > 0 ? <p className="stone-foot-note">{COPY.stone.dragHint}</p> : null}
        </>
      )}

      <Modal
        open={writing !== null}
        title={COPY.stone.intoWaterTitle}
        onClose={() => setWriting(null)}
        label="stone-into-water"
        footer={
          <>
            <span className="modal-foot-note">{COPY.stone.intoWaterDone}</span>
            <button
              type="button"
              className="button primary"
              disabled={!draft.trim()}
              onClick={submitWriting}
            >
              {COPY.stone.intoWaterConfirm}
            </button>
          </>
        }
      >
        <div className="stone-water">
          <p className="stone-water-ghost" aria-hidden="true">
            {writing?.text}
          </p>
          <p className="stone-water-ghost-note">{COPY.stone.intoWaterGhost}</p>
          <textarea
            ref={waterRef}
            className="stone-water-input"
            value={draft}
            rows={4}
            placeholder={COPY.stone.intoWaterPlaceholder}
            aria-label={COPY.stone.intoWaterPlaceholder}
            onChange={(event) => setDraft(event.target.value)}
            autoFocus
          />
        </div>
      </Modal>
    </div>
  );
}

/** 默认按捡到时间倒序；手动拖过的用 order 排前面。 */
function stoneSorted(stones: Stone[]): Stone[] {
  return [...stones].sort((a, b) => {
    const ao = a.order ?? 0;
    const bo = b.order ?? 0;
    if (ao !== bo) return bo - ao;
    return b.saved_at - a.saved_at;
  });
}

export type { Stone };
