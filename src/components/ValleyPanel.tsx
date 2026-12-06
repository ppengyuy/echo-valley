import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { RefObject } from 'react';
import { COPY } from '../copy';
import type { ChatMessage, Echo, EchoOffer, MirrorInvite, MirrorStage, MoodKind, Season, Stone, WeatherKind } from '../types';
import { ChatThread } from './ChatThread';
import { Composer } from './Composer';
import { EchoComposer, type EchoDraft } from './EchoComposer';
import { EchoList, type EchoSection, type RelateHint } from './EchoList';
import { LiuKanshan } from '../avatar/LiuKanshan';
import { QuietCompanion, type QuietMode } from './QuietCompanion';
import { RippleOverlay } from './RippleOverlay';
import { useIdle } from '../utils/useIdle';
import SplitText from '../motion/SplitText.jsx';

interface ValleyPanelProps {
  ripple: { text: string; key: number } | null;
  tracking?: boolean;
  dragWagKey?: number;
  weatherKind?: WeatherKind | null;
  tab: 'talk' | 'echoes';
  onTab: (tab: 'talk' | 'echoes') => void;
  onOpenPlan: () => void;
  season: Season;
  messages: ChatMessage[];
  echoes: Echo[];
  offer: EchoOffer | null;
  mirrorInvite: MirrorInvite | null;
  mirrorStage: MirrorStage;
  typing: boolean;
  onSend: (text: string, silent: boolean) => void;
  onAcceptOffer: () => void;
  onDeclineOffer: () => void;
  onRequestReply: () => void;
  onSilentKeep: () => void;
  onAcceptMirror: () => void;
  onDeclineMirror: () => void;
  onExitMirror: () => void;
  echoView: 'active' | 'archive';
  onEchoView: (view: 'active' | 'archive') => void;
  tagFilter: string;
  onTagFilter: (tag: string) => void;
  onOpenEcho: (echo: Echo) => void;
  onArchiveEcho: (echo: Echo, archived: boolean) => void;
  onDeleteEcho: (echo: Echo) => void;
  onClearEchoes: () => void;
  onTogglePin?: (echo: Echo) => void;
  pinnedCount?: number;
  justSavedId: string | null;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  className?: string;
  quietPanelOpen: boolean;
  onQuietPanelOpen: (value: boolean) => void;
  quietMode: QuietMode;
  onQuietMode: (mode: QuietMode) => void;
  onQuietWriteSelf: (text: string) => void;
  onQuietListen: () => void;
  onQuietCrisis: (text: string) => void;
  /** 静默态里跳去「静一下心」。 */
  onQuietCalm: () => void;
  reduced: boolean;
  // 溪边的石子
  echoSection: EchoSection;
  onEchoSection: (section: EchoSection) => void;
  stones: Stone[];
  justPickedId: string | null;
  onStoneIntoWater: (stone: Stone, written: string) => void;
  onStoneToPath: (stone: Stone) => void;
  onStoneLetFlow: (stone: Stone) => void;
  onStoneReorder: (id: string, targetId: string) => void;
  onStoneTags: (id: string, tags: string[]) => void;
  /** 输入时递一颗旧石子：在「回音与石子」里打开它。 */
  onOpenStone?: (id: string) => void;
  /** 要直接展开的那颗石子（从输入框点过来）。 */
  stoneFocus?: string | null;
  onStoneFocusHandled?: () => void;
  /** 新旧回音相近的提示；判定在上层完成。 */
  relateHint?: RelateHint | null;
  onRelateListen?: (hint: RelateHint) => void;
  onRelateSkip?: () => void;
  /** 两种「找一点帮助」：找同类 / 理一理。 */
  onHelper?: (mode: 'similar' | 'name', text: string) => void;
  /** 是否允许模型参考用户自己保存过的回音。 */
  rememberMe?: boolean;
  onToggleRemember?: () => void;
  /** 练习带过来的可编辑草稿；确认后才成为正式回音。 */
  echoDraft?: EchoDraft | null;
  onEchoSave?: (text: string) => boolean;
  onEchoDiscard?: () => void;
  /** 看看最近这些回音里有没有反复出现的同一条线。 */
  onEchoThread?: () => void;
  /** 这几天有考试：语气放轻，不加码。 */
  examSoon?: boolean;
  /** 好几天没开口时，溪边安静放一颗旧石子；点才展开，不催。 */
  returnStone?: Stone | null;
}

function FogPatch() {
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const [hint, setHint] = useState(true);
  const timer = useRef(0);

  const openAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    setPoint({ x, y });
    setHint(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPoint(null), 2600);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const style = {
    '--fog-x': point ? `${point.x}%` : '-20%',
    '--fog-y': point ? `${point.y}%` : '-20%',
  } as CSSProperties;

  return (
    <div
      className="fog-patch"
      style={style}
      role="button"
      tabIndex={0}
      aria-label="在雾上轻轻划一下"
      onPointerDown={openAt}
      onPointerMove={openAt}
      onPointerLeave={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setPoint(null), 1400);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        setPoint({ x: 50, y: 50 });
        setHint(false);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setPoint(null), 2600);
      }}
    >
      {hint ? <span className="fog-hint">在雾上轻轻划一下</span> : null}
    </div>
  );
}

function HobbyBook() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3.5 6.6c3.6-1.6 6.2-1.6 8.5.4v11.3c-2.3-2-4.9-2-8.5-.4V6.6Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path
        d="M20.5 6.6c-3.6-1.6-6.2-1.6-8.5.4v11.3c2.3-2 4.9-2 8.5-.4V6.6Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path className="hobby-page" d="M12 7v11.3" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function ValleyPanel({
  ripple,
  tracking = false,
  dragWagKey = 0,
  weatherKind,
  tab,
  onTab,
  onOpenPlan,
  season,
  messages,
  echoes,
  offer,
  mirrorInvite,
  mirrorStage,
  typing,
  onSend,
  onAcceptOffer,
  onDeclineOffer,
  onRequestReply,
  onSilentKeep,
  onAcceptMirror,
  onDeclineMirror,
  onExitMirror,
  echoView,
  onEchoView,
  tagFilter,
  onTagFilter,
  onOpenEcho,
  onArchiveEcho,
  onDeleteEcho,
  onClearEchoes,
  onTogglePin,
  pinnedCount,
  justSavedId,
  composerRef,
  className = '',
  quietPanelOpen,
  onQuietPanelOpen,
  quietMode,
  onQuietMode,
  onQuietWriteSelf,
  onQuietListen,
  onQuietCrisis,
  onQuietCalm,
  reduced,
  echoSection,
  onEchoSection,
  stones,
  justPickedId,
  onStoneIntoWater,
  onStoneToPath,
  onStoneLetFlow,
  onStoneReorder,
  onStoneTags,
  onOpenStone,
  stoneFocus = null,
  onStoneFocusHandled,
  relateHint = null,
  onRelateListen,
  onRelateSkip,
  onHelper,
  rememberMe = false,
  onToggleRemember,
  echoDraft = null,
  onEchoSave,
  onEchoDiscard,
  onEchoThread,
  examSoon = false,
  returnStone = null,
}: ValleyPanelProps) {
  const activeCount = echoes.filter((echo) => !echo.archived).length;
  const [returnOpen, setReturnOpen] = useState(false);
  useEffect(() => {
    if (!returnStone) setReturnOpen(false);
  }, [returnStone?.id]);
  const idleDelay = new URLSearchParams(window.location.search).get('idle') === '1' ? 2500 : 120000;
  const idle = useIdle(idleDelay);
  const [hobbyNote, setHobbyNote] = useState(false);
  const hobbyTimer = useRef(0);
  // 「再问一次」：把旧消息填回输入框。nonce 保证连点同一条也能重新触发。
  const [reuse, setReuse] = useState<{ text: string; nonce: number } | null>(null);
  const reuseNonce = useRef(0);
  // 回音页子视图：列表 / 单独的写回音页；写表单不再常驻列表上方。
  const [echoPane, setEchoPane] = useState<'list' | 'compose'>('list');

  useEffect(() => {
    if (echoDraft) setEchoPane('compose');
  }, [echoDraft]);
  const handleReuse = (text: string) => {
    reuseNonce.current += 1;
    setReuse({ text, nonce: reuseNonce.current });
  };

  const lastWeather = [...messages]
    .reverse()
    .find((message) => message.weather)?.weather?.kind;
  const forceMist = new URLSearchParams(window.location.search).get('mist') === '1';
  const misty =
    forceMist || weatherKind === 'mist' || (weatherKind == null && lastWeather === 'mist');

  // 形象档位只由当下天气轻轻带动：焦虑收拢、疲惫打盹、平稳呼吸、轻快抬头；
  // 没有明确天气时保持自然站立，不替用户下判断，也不做惩罚式变灰。
  const moodWeather = weatherKind ?? lastWeather;
  const foxMood: MoodKind | undefined =
    moodWeather === 'mist'
      ? 'anxious'
      : moodWeather === 'rain'
        ? 'tired'
        : moodWeather === 'breeze'
          ? 'calm'
          : moodWeather === 'clear'
            ? 'good'
            : undefined;

  useEffect(() => () => window.clearTimeout(hobbyTimer.current), []);

  const openHobby = () => {
    setHobbyNote(true);
    window.clearTimeout(hobbyTimer.current);
    hobbyTimer.current = window.setTimeout(() => setHobbyNote(false), 6200);
  };

  return (
    <section
      className={`panel valley-panel ${className} ${quietMode === 'sit' ? 'quiet-sit-active' : ''}`}
      aria-labelledby="valley-title"
    >
      <div className="panel-head valley-head">
        <div className="valley-title">
          <p className="eyebrow">
            <span className="eyebrow-line" aria-hidden="true" />
            {COPY.valley}
          </p>
          <SplitText
            key={`vt-${tab}`}
            id="valley-title"
            tag="h2"
            text={tab === 'talk' ? '山谷在听' : '山谷里的回音'}
            splitType="chars"
            effect="rise"
            trigger="load"
            duration={1.2}
            delay={60}
          />
          <span className="season-line">{COPY.seasonIntro[season]}</span>
          {examSoon ? (
            <span className="season-line exam-soon-line">这几天有考试，山谷说话会放轻一点，不加码。</span>
          ) : null}
        </div>

        <div className="valley-mascot">
          <LiuKanshan
            className="valley-fox"
            nodKey={ripple?.key}
            wagKey={(ripple?.key ?? 0) + dragWagKey}
            tracking={tracking}
            focus={quietMode === 'sit'}
            interactive
            talking={typing}
            mood={foxMood}
          />
          {idle ? (
            <button
              type="button"
              className="fox-hobby"
              aria-label="看看刘看山在做什么"
              title="看看刘看山在做什么"
              onClick={openHobby}
            >
              <HobbyBook />
            </button>
          ) : null}
          {hobbyNote ? <p className="fox-hobby-note">刘看山在看一本没有封面的书。</p> : null}
          {misty && !ripple ? <FogPatch /> : null}
        </div>
      </div>

      <nav className="entry-nav" aria-label="在回音谷里做什么">
        <button
          type="button"
          className={tab === 'talk' ? 'is-on' : ''}
          aria-pressed={tab === 'talk'}
          title={COPY.entryHint.talk}
          onClick={() => {
            onTab('talk');
            composerRef.current?.focus();
          }}
        >
          {COPY.entry.talk}
        </button>
        <button type="button" title={COPY.entryHint.plan} onClick={onOpenPlan}>
          {COPY.entry.plan}
        </button>
        <button
          type="button"
          className={tab === 'echoes' ? 'is-on' : ''}
          aria-pressed={tab === 'echoes'}
          title={COPY.entryHint.listen}
          onClick={() => onTab('echoes')}
        >
          {COPY.entry.listen}
          {activeCount > 0 ? <span className="nav-count">{activeCount}</span> : null}
        </button>
      </nav>

      <div className="valley-body">
        <div className="tab-pane" key={tab}>
          {tab === 'talk' ? (
            <>
              {returnStone && onOpenStone ? (
                <div className={`return-stone ${returnOpen ? 'is-open' : ''}`}>
                  {returnOpen ? (
                    <>
                      <p className="return-stone-text">{returnStone.text}</p>
                      <div className="return-stone-actions">
                        <button
                          type="button"
                          className="text-button small"
                          onClick={() => onOpenStone(returnStone.id)}
                        >
                          去溪滩上看看它
                        </button>
                        <button
                          type="button"
                          className="text-button small"
                          onClick={() => setReturnOpen(false)}
                        >
                          先收起来
                        </button>
                      </div>
                    </>
                  ) : (
                    <button type="button" className="return-stone-toggle" onClick={() => setReturnOpen(true)}>
                      <span className="return-stone-dot" aria-hidden="true" />
                      溪边安静放着一颗你以前的石子，想看再看
                    </button>
                  )}
                </div>
              ) : null}
              <ChatThread
                messages={messages}
                offer={offer}
                mirrorInvite={mirrorInvite}
                mirrorStage={mirrorStage}
                typing={typing}
                onAcceptOffer={onAcceptOffer}
                onDeclineOffer={onDeclineOffer}
                onRequestReply={onRequestReply}
                onSilentKeep={onSilentKeep}
                onAcceptMirror={onAcceptMirror}
                onDeclineMirror={onDeclineMirror}
                onReuse={handleReuse}
                onHelper={onHelper}
              />
              <Composer
                onSend={onSend}
                onExitMirror={onExitMirror}
                mirrorStage={mirrorStage}
                showQuick={messages.length <= 1}
                disabled={typing}
                inputRef={composerRef}
                quiet={quietMode !== 'off'}
                quietPanelOpen={quietPanelOpen}
                onToggleQuiet={() => {
                  onQuietMode('off');
                  onQuietPanelOpen(!quietPanelOpen);
                }}
                rememberMe={rememberMe}
                onToggleRemember={onToggleRemember}
                reuse={reuse}
                stones={stones}
                onOpenStone={onOpenStone}
              />
              <QuietCompanion
                panelOpen={quietPanelOpen}
                onPanelOpen={onQuietPanelOpen}
                mode={quietMode}
                onMode={onQuietMode}
                onWriteSelf={onQuietWriteSelf}
                onListen={onQuietListen}
                onCrisis={onQuietCrisis}
                onCalm={onQuietCalm}
                messages={messages}
                reduced={reduced}
              />
            </>
          ) : echoPane === 'compose' && echoSection === 'echoes' && onEchoSave && onEchoDiscard ? (
            <EchoComposer
              draft={echoDraft}
              onSave={(text) => {
                const ok = onEchoSave(text);
                if (ok) setEchoPane('list');
                return ok;
              }}
              onDiscard={() => {
                onEchoDiscard();
                setEchoPane('list');
              }}
            />
          ) : (
            <EchoList
            echoes={echoes}
              view={echoView}
              onView={onEchoView}
              tagFilter={tagFilter}
              onTagFilter={onTagFilter}
              onOpen={onOpenEcho}
              onArchive={onArchiveEcho}
              onDelete={onDeleteEcho}
              onClear={onClearEchoes}
              onTogglePin={onTogglePin}
              pinnedCount={pinnedCount}
              justSavedId={justSavedId}
              section={echoSection}
              onSection={onEchoSection}
              stones={stones}
              reduced={reduced}
              onStoneIntoWater={onStoneIntoWater}
              onStoneToPath={onStoneToPath}
              onStoneLetFlow={onStoneLetFlow}
              onStoneReorder={onStoneReorder}
              onStoneTags={onStoneTags}
              stoneFocus={stoneFocus}
              onStoneFocusHandled={onStoneFocusHandled}
              justPickedId={justPickedId}
              relateHint={relateHint}
              onRelateListen={onRelateListen}
              onRelateSkip={onRelateSkip}
              onEchoThread={onEchoThread}
              onCompose={() => setEchoPane('compose')}
            />
          )}
        </div>
      </div>

      {ripple ? <RippleOverlay key={ripple.key} text={ripple.text} /> : null}
    </section>
  );
}
